/** Shown to the member who added a work, for as long as nobody else can see it. */
export function UncheckedNotice({ status }: { status: "open" | "rejected" }) {
  return (
    <p role="status" className="mb-4 border rule px-4 py-3 text-sm">
      {status === "open"
        ? "Only you can see this for now. We check every work a member adds, then show it to everyone."
        : "We could not add this work to the catalogue. It stays in your diary, where only you can see it."}
    </p>
  );
}
