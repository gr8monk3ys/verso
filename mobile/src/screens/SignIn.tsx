import { useRef, useState } from "react";
import { KeyboardAvoidingView, Linking, ScrollView, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SERVER, signIn } from "../device";
import { useEnter } from "../session";
import { Text } from "../text";
import { color, display } from "../theme";
import { Button, Field, LinkText, Notice, s } from "../ui";

export function SignIn(props: { inSheet?: boolean; handle?: string }) {
  const enter = useEnter();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // Not state: Return, or a password manager, can submit before a render has caught up with the fields.
  const identifier = useRef(props.handle ?? "");
  const password = useRef("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const who = identifier.current.trim();
    if (busy || !who || !password.current) return;
    setBusy(true);
    setError(null);
    const result = await signIn(who, password.current);
    if ("error" in result) {
      setError(result.error);
      setBusy(false);
    } else await enter(result.token, result.user);
  }

  const form = (
    <View style={{ gap: 16 }}>
      {!props.inSheet && (
        <View style={{ gap: 8, marginBottom: 8 }}>
          <Text style={{ fontFamily: display, fontSize: 34, letterSpacing: 2, color: color.ink }}>VERSO</Text>
          <Text accessibilityRole="header" style={s.title}>
            Sign in
          </Text>
        </View>
      )}
      {error && (
        <Notice>
          <Text style={s.text}>{error}</Text>
        </Notice>
      )}
      <Field
        label="Handle or email"
        defaultValue={props.handle}
        onChangeText={(text) => void (identifier.current = text)}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        textContentType="username"
        returnKeyType="next"
      />
      <Field
        label="Password"
        onChangeText={(text) => void (password.current = text)}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
      />
      <Button primary title={busy ? "Signing in…" : "Sign in"} disabled={busy} onPress={() => void submit()} />
      {!props.inSheet && (
        <View>
          <LinkText title="No account? Start a diary" onPress={() => router.push("/sign-up")} />
          <LinkText title="Forgot your password?" onPress={() => void Linking.openURL(`${SERVER}/forgot`)} />
        </View>
      )}
    </View>
  );
  if (props.inSheet) return form;
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: color.linen }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 24, paddingTop: insets.top + 48, paddingBottom: insets.bottom + 24 }}
      >
        {form}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
