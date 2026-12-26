import { useState } from "react";
import { Alert, Pressable, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { REPORT_REASONS } from "../../../src/lib/report-reasons.mjs";
import { Body, Page, useBack } from "../pieces";
import { Text } from "../text";
import { color } from "../theme";
import { Button, Field, s } from "../ui";
import { useAct } from "../usePage";

export default function Report() {
  const { type, id, name } = useLocalSearchParams<{ type: string; id: string; name: string }>();
  const back = useBack();
  const act = useAct();
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function send() {
    setBusy(true);
    const sent = await act("POST", "/reports", { type, id: Number(id), reason, note: note.trim() });
    setBusy(false);
    if (!sent) return;
    Alert.alert("Thank you", "A person will read this. Whoever wrote it is not told who reported it.");
    back();
  }

  return (
    <Page title="Report" backTitle="Cancel" card>
      <Body>
        <Text style={s.text}>What is wrong with {name}?</Text>
        <View accessibilityRole="radiogroup">
          {REPORT_REASONS.map(({ value, label }) => (
            <Pressable
              key={value}
              accessibilityRole="radio"
              accessibilityState={{ checked: reason === value }}
              onPress={() => setReason(value)}
              style={[s.row, { minHeight: 48, borderBottomWidth: 1, borderBottomColor: color.line }]}
            >
              <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: 1, borderColor: color.edge, backgroundColor: reason === value ? color.stamp : color.field }} />
              <Text style={[s.text, { flex: 1 }]}>{label}</Text>
            </Pressable>
          ))}
        </View>
        <Field label="Anything we should know (optional)" value={note} onChangeText={setNote} multiline maxLength={2000} style={{ minHeight: 90, textAlignVertical: "top" }} />
        <Button primary title={busy ? "Sending…" : "Send the report"} disabled={busy || !reason} onPress={() => void send()} />
      </Body>
    </Page>
  );
}
