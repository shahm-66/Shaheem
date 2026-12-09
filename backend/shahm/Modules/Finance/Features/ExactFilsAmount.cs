using System.Buffers;
using System.Numerics;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.OpenApi;
using Microsoft.OpenApi;
using Shahm.Modules.Finance.Domain;

namespace Shahm.Modules.Finance.Features;

/// <summary>
/// A wallet command amount read from the original JSON token, before any numeric conversion
/// (D-A109 review, 2026-12-09). Accepted shape: a JSON integer literal (<c>1000</c>) from 1 to
/// 2^53 − 1. A fraction or exponent (<c>1000.0</c>, <c>1000.00000000000000000000000001</c>,
/// <c>1e3</c>), a quoted value (<c>"1000"</c>) or any other JSON type is never narrowed or rounded:
/// it carries the field error code in <see cref="Error"/> and the endpoint refuses it before any write.
/// </summary>
/// <remarks>
/// Request DTOs declare it non-nullable: then this converter reads the property itself, and the
/// serializer buffers the whole value (array or object included) before calling it, also when the
/// body is streamed. A <c>Nullable&lt;T&gt;</c> wrapper skips that buffering. <c>default</c>
/// (property absent or JSON <c>null</c>) is <see cref="IsMissing"/>.
/// </remarks>
/// <param name="Value">The exact amount; meaningful only when <see cref="Error"/> is null.</param>
/// <param name="Error">The <c>amountFils</c> field error code, or null for a valid amount.</param>
[JsonConverter(typeof(ExactFilsAmountConverter))]
public readonly record struct ExactFilsAmount(long Value, string? Error)
{
    /// <summary>The literal is a number but not a plain integer (fraction or exponent).</summary>
    public const string NotInteger = "amount_not_integer";
    /// <summary>Zero or negative.</summary>
    public const string NotPositive = "amount_must_be_positive";
    /// <summary>Above 2^53 − 1.</summary>
    public const string OutOfRange = "amount_out_of_range";
    /// <summary>A quoted string, boolean, array or object instead of a JSON number.</summary>
    public const string NotNumber = "amount_must_be_number";

    /// <summary>True when the property was absent or JSON <c>null</c> (no valid amount is 0).</summary>
    public bool IsMissing => Error is null && Value == 0;

    /// <summary>Classifies one JSON number literal exactly (ASCII text as it appeared in the body).</summary>
    public static ExactFilsAmount FromLiteral(string literal)
    {
        // JSON grammar: -?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)? — the reader has already checked it.
        if (literal.AsSpan().IndexOfAny('.', 'e', 'E') >= 0) return new(0, NotInteger);
        var value = BigInteger.Parse(literal, System.Globalization.CultureInfo.InvariantCulture);
        if (value <= 0) return new(0, NotPositive);
        if (value > CaptainWalletRules.MaxExactFils) return new(0, OutOfRange);
        return new((long)value, null);
    }
}

/// <summary>Reads <see cref="ExactFilsAmount"/> from the raw token; never throws for a well-formed value.</summary>
public sealed class ExactFilsAmountConverter : JsonConverter<ExactFilsAmount>
{
    /// <inheritdoc />
    public override ExactFilsAmount Read(ref Utf8JsonReader reader, Type typeToConvert, JsonSerializerOptions options)
    {
        switch (reader.TokenType)
        {
            case JsonTokenType.Number:
                var raw = reader.HasValueSequence ? reader.ValueSequence.ToArray() : reader.ValueSpan.ToArray();
                return ExactFilsAmount.FromLiteral(Encoding.ASCII.GetString(raw));
            case JsonTokenType.Null:
                return default;
            case JsonTokenType.StartArray:
            case JsonTokenType.StartObject:
                // The serializer has read the whole value ahead, but a streamed body leaves the reader
                // non-final, where Skip() throws; TrySkip() consumes the buffered value.
                if (!reader.TrySkip()) throw new JsonException("amountFils value is incomplete.");
                return new(0, ExactFilsAmount.NotNumber);
            default:
                // String (quoted numbers are not accepted), true, false.
                return new(0, ExactFilsAmount.NotNumber);
        }
    }

    /// <inheritdoc />
    public override void Write(Utf8JsonWriter writer, ExactFilsAmount value, JsonSerializerOptions options) => writer.WriteNumberValue(value.Value);
}

/// <summary>Documents <see cref="ExactFilsAmount"/> as the integer it accepts on the wire.</summary>
internal sealed class ExactFilsAmountSchema : IOpenApiSchemaTransformer
{
    /// <inheritdoc />
    public Task TransformAsync(OpenApiSchema schema, OpenApiSchemaTransformerContext context, CancellationToken ct)
    {
        var type = context.JsonTypeInfo.Type;
        if (type != typeof(ExactFilsAmount)) return Task.CompletedTask;
        schema.Type = JsonSchemaType.Integer;
        schema.Format = "int64";
        schema.Minimum = "1";
        schema.Maximum = CaptainWalletRules.MaxExactFils.ToString(System.Globalization.CultureInfo.InvariantCulture);
        schema.Properties?.Clear();
        schema.Required?.Clear();
        schema.Description = "Positive whole fils as a plain JSON integer literal (1 … 9007199254740991). Fractions, exponents, quoted numbers and other JSON types are refused with a field error and never rounded.";
        return Task.CompletedTask;
    }
}
