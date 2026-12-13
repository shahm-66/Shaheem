using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.EntityFrameworkCore;

namespace Shahm.IntegrationTests.Infrastructure;

/// <summary>The stored answer formats Captain commands wrote before their replay records were redacted.</summary>
public enum LegacyCaptainPayload
{
    /// <summary>Slice C1: no arrival time, origin or exact destination field yet.</summary>
    C1,
    /// <summary>Slice C2: C1 plus the arrival time.</summary>
    C2,
    /// <summary>R7: C2 plus the origin and the exact external destination.</summary>
    R7,
}

/// <summary>
/// Replay records of the Captain commands (acceptance, arrival) for the visibility tests. The legacy
/// payloads are written out here field by field, never through the production DTO or its storage path, so
/// changing how new records are stored cannot turn the legacy tests into tests of the new format. Their
/// customer data is synthetic and differs from the order's own, so an answer shows which one it used.
/// </summary>
public static class CaptainReplayFixtures
{
    /// <summary>Values that exist only inside a legacy payload; no answer may ever contain one.</summary>
    private static readonly string[] LegacyOnlyValues =
        ["اسم من سجل قديم", "0790000001", "ملاحظة من سجل قديم", "98765", "31.5551", "35.5551", "عنوان من سجل قديم", "مبنى من سجل قديم", "حقل قديم إضافي"];

    private static readonly string[] AssignmentOnlyFields = ["customerName", "customerPhone", "deliveryNotes", "goodsAmountFils", "externalDestination"];

    private static readonly string[] BasicFields =
        ["orderId", "orderNumber", "status", "storeName", "pickup", "destinationLabel", "deliveryFeeFils", "createdAt", "pickupArrivedAt", "origin"];

    /// <summary>
    /// Replaces the stored answer of one completed command with a payload in an old format, built from the
    /// command's real <paramref name="answer"/> plus the sensitive values. The key, fingerprint and status stay.
    /// </summary>
    public static async Task MakeLegacyAsync(this ShahmApiFactory factory, LegacyCaptainPayload format, Guid captainId, string commandType, string key, JsonElement answer)
    {
        JsonNode? Copy(string field) => JsonNode.Parse(answer.GetProperty(field).GetRawText());
        var pickup = Copy("pickup")!.AsObject();
        pickup["legacyExtra"] = "حقل قديم إضافي"; // unknown fields must not pass, nested or not
        var body = new JsonObject
        {
            ["orderId"] = Copy("orderId"), ["orderNumber"] = Copy("orderNumber"), ["status"] = Copy("status"), ["storeName"] = Copy("storeName"),
            ["pickup"] = pickup, ["destinationLabel"] = Copy("destinationLabel"),
            ["customerName"] = "اسم من سجل قديم", ["customerPhone"] = "0790000001", ["deliveryNotes"] = "ملاحظة من سجل قديم",
            ["deliveryFeeFils"] = Copy("deliveryFeeFils"), ["goodsAmountFils"] = 98765, ["createdAt"] = Copy("createdAt"),
            ["legacyExtra"] = "حقل قديم إضافي",
        };
        if (format >= LegacyCaptainPayload.C2) body["pickupArrivedAt"] = Copy("pickupArrivedAt");
        if (format >= LegacyCaptainPayload.R7)
        {
            body["origin"] = Copy("origin");
            body["externalDestination"] = new JsonObject
            {
                ["latitude"] = 31.5551, ["longitude"] = 35.5551, ["addressText"] = "عنوان من سجل قديم", ["buildingDetails"] = "مبنى من سجل قديم",
            };
        }
        var payload = new JsonObject { ["location"] = null, ["body"] = body }.ToJsonString();
        var updated = await factory.WithDbAsync(db => db.Database.ExecuteSqlAsync($"""
            UPDATE system.idempotency_records SET response_payload = {payload}::jsonb
            WHERE actor_user_id = {captainId} AND command_type = {commandType} AND operation_key = {key} AND processing_state = 'completed'
            """));
        Assert.Equal(1, updated);
        Assert.Equal("0790000001", (await factory.StoredBodyAsync(captainId, commandType, key)).GetProperty("customerPhone").GetString());
    }

    /// <summary>The body kept in the replay record of one command.</summary>
    public static async Task<JsonElement> StoredBodyAsync(this ShahmApiFactory factory, Guid captainId, string commandType, string key)
    {
        var payload = await factory.WithDbAsync(db => db.Database.SqlQuery<string>($"""
            SELECT response_payload::text AS "Value" FROM system.idempotency_records
            WHERE actor_user_id = {captainId} AND command_type = {commandType} AND operation_key = {key}
            """).SingleAsync());
        return JsonDocument.Parse(payload).RootElement.GetProperty("body").Clone();
    }

    /// <summary>The order's assignments, events, offers and audit rows; equal before and after a replay.</summary>
    public static async Task<(int Assignments, int Events, int Offers, int Audits)> OrderWritesAsync(this ShahmApiFactory factory, Guid orderId)
    {
        Task<int> Count(FormattableString sql) => factory.WithDbAsync(db => db.Database.SqlQuery<int>(sql).SingleAsync());
        var resource = orderId.ToString("D");
        return (await Count($"SELECT count(*)::int AS \"Value\" FROM orders.order_assignments WHERE order_id = {orderId}"),
            await Count($"SELECT count(*)::int AS \"Value\" FROM orders.order_events WHERE order_id = {orderId}"),
            await Count($"SELECT count(*)::int AS \"Value\" FROM dispatch.order_offers WHERE order_id = {orderId}"),
            await Count($"SELECT count(*)::int AS \"Value\" FROM system.audit_events WHERE resource_id = {resource}"));
    }

    /// <summary>Asserts a successful replay: 200 with the replay header and no value from a legacy payload.</summary>
    public static void AssertReplay(ApiResult replay)
    {
        Assert.True(replay.Status == HttpStatusCode.OK, replay.Raw);
        Assert.Equal("true", replay.Headers.GetValues("Idempotent-Replayed").Single());
        // Compare parsed text as well: the raw body may escape Arabic letters.
        var text = replay.Raw + JsonNode.Parse(replay.Raw)!.ToJsonString(new() { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping });
        Assert.All(LegacyOnlyValues, value => Assert.DoesNotContain(value, text));
    }

    /// <summary>Asserts that a body has the basic fields of <paramref name="original"/> and nothing assignment-only.</summary>
    public static void AssertRedacted(JsonElement original, JsonElement body)
    {
        Assert.Equal(BasicFields.Concat(AssignmentOnlyFields).Order(), body.EnumerateObject().Select(p => p.Name).Order());
        Assert.All(AssignmentOnlyFields, field => Assert.Equal(JsonValueKind.Null, body.GetProperty(field).ValueKind));
        Assert.All(BasicFields, field => Assert.True(JsonElement.DeepEquals(original.GetProperty(field), body.GetProperty(field)), field));
    }
}
