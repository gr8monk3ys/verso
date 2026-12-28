import Link from "next/link";

export const metadata = {
  title: "Help and safety — Verso",
  description: "How to reach Verso, report something, block somebody or delete your account.",
};

/**
 * The support address the App Store and Google Play ask for. Google Play links
 * straight to #delete-account and #child-safety, so those ids have to stay.
 */
export default function SupportPage() {
  return (
    <div className="max-w-prose pb-16">
      <h1 className="display text-4xl md:text-5xl">Help and safety</h1>
      <p className="mt-2 text-sm text-[var(--color-muted)]">
        For Verso on the web and the Verso app on iPhone and Android.
      </p>

      <h2 className="section-title mt-8 mb-2">Reach us</h2>
      <p className="text-sm">
        Verso is made by Lorenzo Scaturchio. For help, a problem or a question,{" "}
        <a href="https://lscaturchio.xyz/contact" className="underline">
          write to him
        </a>{" "}
        and say it is about Verso. If you cannot get into your account, start with{" "}
        <Link href="/forgot" className="underline">a new password</Link>.
      </p>

      <h2 className="section-title mt-6 mb-2">Report or block somebody</h2>
      <p className="text-sm">
        Every review, reply and profile has a Report link, on the web and in the app. For a list, report
        the profile of whoever made it. Slurs are starred out as they are posted. A person reads each report and takes down what breaks the{" "}
        <Link href="/terms" className="underline">terms</Link>. To stop seeing somebody, open their
        profile and choose Block: neither of you sees the other after that.
      </p>

      <h2 id="delete-account" className="section-title mt-6 mb-2 scroll-mt-6">Delete your account</h2>
      <p className="text-sm">
        In the app, open You, then Settings, then Delete your account. Without the app,{" "}
        <Link href="/me/settings" className="underline">sign in here</Link> and find the same button at
        the end of your settings. It asks you to confirm, and then it happens at once. If you cannot
        sign in, write to us from the address on your account and we will delete it for you.
      </p>
      <p className="mt-2 text-sm">
        Everything goes: your profile, email, diary, reviews, replies, private notes, photos, lists,
        likes and follows. Nothing is kept back, and it cannot be undone, so take{" "}
        <Link href="/me/export" className="underline">a copy of your diary</Link> first if you want one.
        Database backups hold a copy for a short while, until they are replaced.
      </p>

      <h2 id="child-safety" className="section-title mt-6 mb-2 scroll-mt-6">Child safety</h2>
      <p className="text-sm">
        Verso allows no sexual abuse or exploitation of children, in words, pictures or contact between
        members. You have to be 13 or older to have an account. When we learn of such material we take
        it down, close the account and report it to the National Center for Missing &amp; Exploited
        Children or the authority where you live. Use Report on the review, reply or profile, or{" "}
        <a href="https://lscaturchio.xyz/contact" className="underline">write to us</a>. If a child is
        in danger now, call the police first.
      </p>
    </div>
  );
}
