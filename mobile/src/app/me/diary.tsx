import { useRouter } from "expo-router";
import { Page } from "../../pieces";
import { Diary } from "../../screens/Diary";

export default function MyDiary() {
  const router = useRouter();
  return (
    <Page title="Diary">
      <Diary onOpen={(key) => router.push(`/entry/${encodeURIComponent(key)}`)} onLog={() => router.navigate("/log")} />
    </Page>
  );
}
