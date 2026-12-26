import { useRouter } from "expo-router";
import { Log } from "../../screens/Log";

export default function LogTab() {
  const router = useRouter();
  return <Log onOpen={(key) => router.push(`/entry/${encodeURIComponent(key)}`)} />;
}
