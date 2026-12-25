import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import { SafeAreaProvider } from "react-native-safe-area-context";
import type { Store } from "./core/store";
import { keepToken, openDiary, readToken, type User } from "./device";
import { finishInterruptedPhoto } from "./photo";
import { Home } from "./screens/Home";
import { SignIn } from "./screens/SignIn";
import { color } from "./theme";
import { s, Sheet } from "./ui";
import { VersoProvider } from "./verso";

void SplashScreen.preventAutoHideAsync();

/** Who is using the app is kept with the diary, so opening it never needs the server. */
type Session = { user: User | null; token: string | null };

export function App() {
  const [store, setStore] = useState<Store | null>(null);
  const [session, setSession] = useState<Session>({ user: null, token: null });
  const [signingIn, setSigningIn] = useState(false);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const opened = await openDiary();
        await finishInterruptedPhoto(opened);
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

  const signedIn = async (token: string, user: User) => {
    await keepToken(token);
    await store.set("user", user);
    setSession({ token, user });
    setSigningIn(false);
  };

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      {session.user ? (
        // A new session starts over: nothing of the last member's stays on screen.
        <VersoProvider
          key={`${session.user.id} ${session.token}`}
          store={store}
          user={session.user}
          token={session.token}
          onSignedOut={() => setSession({ user: null, token: null })}
          onSignIn={() => setSigningIn(true)}
        >
          <Home />
        </VersoProvider>
      ) : (
        <SignIn onSignedIn={signedIn} />
      )}
      {signingIn && (
        <Sheet title="Sign in" onClose={() => setSigningIn(false)}>
          <SignIn onSignedIn={signedIn} inSheet handle={session.user?.handle} />
        </Sheet>
      )}
    </SafeAreaProvider>
  );
}
