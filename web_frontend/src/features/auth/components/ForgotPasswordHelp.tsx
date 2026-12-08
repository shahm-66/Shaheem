import { useState, type ReactNode } from 'react';
import { Button, Dialog } from '@/shared/components/ui';

/**
 * "Forgot password?" help (FU-1.2 §2.3). There is no reset workflow: the dialog tells the user to
 * contact SHAHM Administration. `contacts` is shown below that instruction only when the page has
 * contacts it can vouch for. The real `/login` passes none, because the API serves no verified
 * support contacts yet. The demo `/demo/login` passes the demo's configured contacts
 * (`DemoSupportContacts`, 2026-12-07). Nothing is invented.
 */
export function ForgotPasswordHelp({ contacts }: { contacts?: ReactNode }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="-my-2 rounded-md py-3 text-sm font-bold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary-300"
      >
        نسيت كلمة المرور؟
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        size="sm"
        title="نسيت كلمة المرور؟"
        footer={<Button onClick={() => setOpen(false)}>حسناً</Button>}
      >
        <p className="text-[15px] leading-relaxed text-ink-soft">لإعادة تعيين كلمة المرور، يُرجى التواصل مع إدارة شهم.</p>
        {contacts}
      </Dialog>
    </>
  );
}
