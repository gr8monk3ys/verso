import { useEffect, useState } from "react";
import { View } from "react-native";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import type { Store } from "../core/store";
import { openDiary, readToken, type User } from "../device";
import { SessionProvider, type Session } from "../session";
import { SignIn } from "../screens/SignIn";
import { Text } from "../text";
import { color } from "../theme";
import { s, Sheet } from "../ui";
import { VersoProvider } from "../verso";

void SplashScreen.preventAutoHideAsync();

export default function Root() {
  const [store, setStore] = useState<Store | null>(null);
  const [session, setSession] = useState<Session>({ user: null, token: null });
  const [signingIn, setSigningIn] = useState(false);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const opened = await openDiary();
        const user = await opened.setting<User>("user");
        setSession({ user, token: user ? await readToken().catch(() => null) : null });
        setStore(opened);
      } catch (error) {
        console.error(error);
        setBroken(true);
      } finally {
        void SplashScreen.hideAsync();
      }
    })();
  }, []);

  if (broken) {
    return (
      <View style={{ flex: 1, justifyContent: "center", padding: 24, backgroundColor: color.linen }}>
        <Text accessibilityRole="alert" style={s.text}>
          The diary on this phone could not be opened. Nothing was changed. Close Verso and open it again.
        </Text>
      </View>
    );
  }
  if (!store) return <View style={{ flex: 1, backgroundColor: color.linen }} />;

  const { user, token } = session;
  const pages = (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.linen } }}>
      <Stack.Protected guard={!!user}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="work/[slug]" />
        <Stack.Screen name="artist/[slug]" />
        <Stack.Screen name="sighting/[id]" />
        <Stack.Screen name="entry/[key]" />
        <Stack.Screen name="u/[handle]/index" />
        <Stack.Screen name="u/[handle]/diary" />
        <Stack.Screen name="u/[handle]/stats" />
        <Stack.Screen name="u/[handle]/people" />
        <Stack.Screen name="u/[handle]/list/[slug]" />
        <Stack.Screen name="lists" />
        <Stack.Screen name="me/diary" />
        <Stack.Screen name="me/queue" />
        <Stack.Screen name="me/watchlist" />
        <Stack.Screen name="me/settings" />
        <Stack.Screen name="report" options={{ presentation: "modal" }} />
      </Stack.Protected>
      <Stack.Protected guard={!user}>
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="sign-up" />
      </Stack.Protected>
    </Stack>
  );
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <SessionProvider
        store={store}
        onSession={(next) => {
          setSession(next);
          setSigningIn(false);
        }}
      >
        {user ? (
          // A new session starts over: nothing of the last member's stays on screen.
          <VersoProvider
            key={`${user.id} ${token}`}
            store={store}
            user={user}
            token={token}
            onSignedOut={() => setSession({ user: null, token: null })}
            onSignIn={() => setSigningIn(true)}
          >
            {pages}
          </VersoProvider>
        ) : (
          pages
        )}
        {signingIn && (
          <Sheet title="Sign in" onClose={() => setSigningIn(false)}>
            <SignIn inSheet handle={user?.handle} />
          </Sheet>
        )}
      </SessionProvider>
    </SafeAreaProvider>
  );
}
