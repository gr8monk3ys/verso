import { Text } from "react-native";
import { useRouter } from "expo-router";
import { Body, Page } from "../pieces";
import { Button, s } from "../ui";

export default function NotFound() {
  const router = useRouter();
  return (
    <Page title="Not here">
      <Body>
        <Text style={s.text}>There is no such page in the app.</Text>
        <Button title="Go to the feed" onPress={() => router.replace("/")} />
      </Body>
    </Page>
  );
}
