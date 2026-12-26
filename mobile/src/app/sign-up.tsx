import { useRef, useState } from "react";
import { Linking, View } from "react-native";
import { SERVER, signUp } from "../device";
import { Body, Page } from "../pieces";
import { useEnter } from "../session";
import { Text } from "../text";
import { Button, Field, LinkText, Notice, s } from "../ui";

export default function SignUp() {
  const enter = useEnter();
  const details = useRef({ handle: "", displayName: "", email: "", password: "" });
  const set = (field: keyof typeof details.current) => (text: string) => void (details.current[field] = text);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (busy) return;
    const { handle, displayName, email, password } = details.current;
    if (!handle.trim() || !password) return setError("Choose a handle and a password.");
    setBusy(true);
    setError(null);
    const result = await signUp({ handle: handle.trim(), displayName: displayName.trim(), email: email.trim(), password });
    if ("error" in result) {
      setError(result.error);
      setBusy(false);
    } else await enter(result.token, result.user);
  }

  return (
    <Page title="Start a diary">
      <Body>
        <Text style={s.text}>Keep the art you have seen. Your diary is public unless you make it private, which you can do any time.</Text>
        {error && (
          <Notice>
            <Text style={s.text}>{error}</Text>
          </Notice>
        )}
        <Field label="Handle" placeholder="a–z, 0–9 and underscore" onChangeText={set("handle")} autoCapitalize="none" autoCorrect={false} autoComplete="username-new" textContentType="username" maxLength={20} />
        <Field label="Name (optional)" onChangeText={set("displayName")} autoComplete="name" textContentType="name" maxLength={80} />
        <Field label="Email (optional, to reset your password)" onChangeText={set("email")} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" autoComplete="email" textContentType="emailAddress" />
        <Field label="Password, at least 8 characters" onChangeText={set("password")} secureTextEntry autoComplete="new-password" textContentType="newPassword" returnKeyType="go" onSubmitEditing={() => void submit()} />
        <View>
          <Text style={s.small}>By starting a diary you accept the terms, which leave no room for abuse of other members.</Text>
          <View style={[s.row, { gap: 20 }]}>
            <LinkText title="Terms" onPress={() => void Linking.openURL(`${SERVER}/terms`)} />
            <LinkText title="Privacy" onPress={() => void Linking.openURL(`${SERVER}/privacy`)} />
          </View>
        </View>
        <Button primary title={busy ? "Starting…" : "Start my diary"} disabled={busy} onPress={() => void submit()} />
      </Body>
    </Page>
  );
}
