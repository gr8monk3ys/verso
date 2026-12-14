"use client";

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { importAction } from "@/app/me/import/actions";
import { pluralize } from "@/lib/format";

const SHOWN = 50;

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn btn-primary" disabled={pending}>
      {pending ? "Importing…" : "Import"}
    </button>
  );
}

export function ImportForm({ maxBytes, tooLargeMessage }: { maxBytes: number; tooLargeMessage: string }) {
  const [state, formAction] = useActionState(importAction, undefined);
  // A file over the server's request limit never reaches the action, so it is turned away here.
  const [tooLarge, setTooLarge] = useState(false);
  const error = tooLarge
    ? tooLargeMessage
    : state && "error" in state
      ? state.error
      : null;
  const result = !tooLarge && state && "added" in state ? state : null;

  return (
    <form
      action={formAction}
      className="mt-6 space-y-4"
      onSubmit={(event) => {
        const file = new FormData(event.currentTarget).get("file");
        const over = file instanceof File && file.size > maxBytes;
        setTooLarge(over);
        if (over) event.preventDefault();
      }}
    >
      <div>
        <label htmlFor="import-file" className="label-caps block">
          Verso JSON export
        </label>
        <input
          id="import-file"
          name="file"
          type="file"
          accept="application/json,.json"
          required
          className="field mt-2 w-full"
        />
      </div>
      <Submit />

      <div role="status">
        {error && <p className="border border-[var(--color-accent)] px-3 py-2 text-sm">{error}</p>}
        {result && (
          <div className="border rule px-3 py-2 text-sm">
            <p>
              Added {pluralize(result.added, "sighting")} to your diary.
              {result.already > 0 && ` ${result.already.toLocaleString()} already there, left as they are.`}
            </p>
            {result.unknown.length > 0 && (
              <>
                <p className="mt-2">
                  {pluralize(result.unknown.length, "sighting")} left out, of works this catalogue
                  does not have:
                </p>
                <ul className="mt-1 list-disc pl-5 text-[var(--color-muted)]">
                  {result.unknown.slice(0, SHOWN).map((work, index) => (
                    <li key={index}>
                      {work.title}
                      {work.artist && `, ${work.artist}`}
                    </li>
                  ))}
                  {result.unknown.length > SHOWN && (
                    <li>and {(result.unknown.length - SHOWN).toLocaleString()} more</li>
                  )}
                </ul>
              </>
            )}
          </div>
        )}
      </div>
    </form>
  );
}
