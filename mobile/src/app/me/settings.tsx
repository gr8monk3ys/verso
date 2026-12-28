import { useState } from "react";
import { Alert, Linking, View } from "react-native";
import type { AccountPage, Member, Profile } from "../../core/online";
import { SERVER } from "../../device";
import { Body, Page, Section, Waiting } from "../../pieces";
import { Text } from "../../text";
import { color } from "../../theme";
import { Button, Check, Field, LinkText, s } from "../../ui";
import { useAct, usePage } from "../../usePage";
import { useVerso } from "../../verso";

export default function Settings() {
  const page = usePage<AccountPage>("/account");
  return (
    <Page title="Settings">
      {page.data ? (
        <Body>
          <About profile={page.data.profile} onSaved={(answer) => page.change(() => answer)} />
          <Blocked members={page.data.blocked} onChange={(blocked) => page.change((now) => ({ ...now, blocked }))} />
          <Section title="About Verso">
            <View>
              <LinkText title="Terms" onPress={() => void Linking.openURL(`${SERVER}/terms`)} />
              <LinkText title="Privacy" onPress={() => void Linking.openURL(`${SERVER}/privacy`)} />
              <LinkText title="Help and safety" onPress={() => void Linking.openURL(`${SERVER}/support`)} />
              <LinkText title="Password, email and your data, on the web" onPress={() => void Linking.openURL(`${SERVER}/me/settings`)} />
            </View>
          </Section>
          <DeleteAccount />
        </Body>
      ) : (
        <Waiting page={page} />
      )}
    </Page>
  );
}

function About({ profile, onSaved }: { profile: Profile; onSaved(page: AccountPage): void }) {
  const act = useAct();
  const { forgetPages } = useVerso();
  const [draft, setDraft] = useState(profile);
  const [state, setState] = useState<"" | "busy" | "saved">("");
  const set = (change: Partial<Profile>) => {
    setDraft((now) => ({ ...now, ...change }));
    setState("");
  };
  async function save() {
    setState("busy");
    const result = await act<AccountPage>("PATCH", "/account", draft);
    setState(result ? "saved" : "");
    if (!result) return;
    forgetPages("/account");
    onSaved(result.answer);
    setDraft(result.answer.profile);
  }
  return (
    <Section title="Your profile">
      <Field label="Name" value={draft.displayName} onChangeText={(displayName) => set({ displayName })} maxLength={80} />
      <Field label="About you" value={draft.bio} onChangeText={(bio) => set({ bio })} multiline maxLength={500} style={{ minHeight: 90, textAlignVertical: "top" }} />
      <Field label="City" value={draft.homeCity} onChangeText={(homeCity) => set({ homeCity })} maxLength={80} />
      <Check label="Private diary" hint="Only you can see your profile and what you log" value={draft.isPrivate} onChange={(isPrivate) => set({ isPrivate })} />
      <Button primary title={state === "busy" ? "Saving…" : "Save"} disabled={state === "busy"} onPress={() => void save()} />
      {state === "saved" && (
        <Text accessibilityLiveRegion="polite" style={s.small}>
          Saved.
        </Text>
      )}
    </Section>
  );
}

function Blocked({ members, onChange }: { members: Member[]; onChange(members: Member[]): void }) {
  const act = useAct();
  const { forgetPages } = useVerso();
  if (!members.length) return null;
  return (
    <Section title="Blocked">
      {members.map((member) => (
        <View key={member.id} style={[s.row, { justifyContent: "space-between" }]}>
          <Text style={[s.text, { flex: 1 }]}>@{member.handle}</Text>
          <Button
            title="Unblock"
            label={`Unblock @${member.handle}`}
            onPress={() =>
              void act("DELETE", `/members/${member.handle}/block`).then((done) => {
                if (!done) return;
                onChange(members.filter((item) => item.id !== member.id));
                forgetPages("/account");
              })
            }
          />
        </View>
      ))}
    </Section>
  );
}

function DeleteAccount() {
  const act = useAct();
  const { user, forgetMe } = useVerso();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const ask = () =>
    Alert.alert(`Delete @${user.handle}?`, "Every sighting, review, photo, list and reply goes, on the web and on this phone. It cannot be brought back.", [
      { text: "Keep my account", style: "cancel" },
      {
        text: "Delete everything",
        style: "destructive",
        onPress: () => {
          setBusy(true);
          void act("DELETE", "/account", { password }).then((done) => (done ? forgetMe() : setBusy(false)));
        },
      },
    ]);

  return (
    <Section title="Delete your account">
      {open ? (
        <View style={[s.slip, { gap: 14, borderColor: color.gilt }]}>
          <Text style={s.text}>Everything you have kept here goes at once, and it cannot be brought back. You can take your diary out as a file on the web first.</Text>
          <Field label="Your password" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" textContentType="password" />
          <Button title={busy ? "Deleting…" : "Delete my account"} disabled={busy || !password} onPress={ask} />
          <LinkText title="Keep it" onPress={() => setOpen(false)} />
        </View>
      ) : (
        <LinkText title="Delete my account" onPress={() => setOpen(true)} />
      )}
    </Section>
  );
}
