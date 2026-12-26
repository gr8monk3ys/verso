import { useRouter } from "expo-router";
import { Page } from "../../pieces";
import { ToRate } from "../../screens/ToRate";

export default function Queue() {
  const router = useRouter();
  return (
    <Page title="To rate">
      <ToRate onOpen={(key) => router.push(`/entry/${encodeURIComponent(key)}`)} />
    </Page>
  );
}
