import { Alert, Linking } from "react-native";
import * as ImagePicker from "expo-image-picker";
import type { Store } from "./core/store";
import { keepPhoto } from "./device";

/** Small enough for the server, which keeps 2000 pixels, and without the place it was taken. */
const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.6, exif: false };
const WAITING_FOR = "photo-for";

async function keepResult(store: Store, key: string, result: ImagePicker.ImagePickerResult): Promise<boolean> {
  const uri = result.assets?.[0]?.uri;
  if (!uri) return false;
  await store.addPhoto(key, await keepPhoto(uri));
  return true;
}

/** Take or choose a photo for one Sighting. Resolves true once it is in the app's own storage. */
export async function addPhoto(store: Store, key: string, from: "camera" | "library"): Promise<boolean> {
  if (from === "camera") {
    const { granted, canAskAgain } = await ImagePicker.requestCameraPermissionsAsync();
    if (!granted) {
      Alert.alert(
        "No camera",
        "Verso may not use the camera. The sighting is logged all the same.",
        canAskAgain ? undefined : [{ text: "Not now", style: "cancel" }, { text: "Settings", onPress: () => void Linking.openSettings() }],
      );
      return false;
    }
  }
  // Android may close the app while the camera is open; this says whose photo comes back.
  await store.set(WAITING_FOR, key);
  try {
    const result = await (from === "camera"
      ? ImagePicker.launchCameraAsync(options)
      : ImagePicker.launchImageLibraryAsync(options));
    return await keepResult(store, key, result);
  } catch (error) {
    console.warn("photo failed", error);
    Alert.alert("No photo", "That photo could not be saved on this device. The sighting is logged all the same.");
    return false;
  } finally {
    await store.set(WAITING_FOR, null);
  }
}

/** The photo that was being taken when Android closed the app. */
export async function finishInterruptedPhoto(store: Store) {
  const key = await store.setting<string>(WAITING_FOR);
  if (!key) return;
  try {
    const result = await ImagePicker.getPendingResultAsync();
    if (result && "assets" in result) await keepResult(store, key, result);
  } catch (error) {
    console.warn("no interrupted photo", error);
  } finally {
    await store.set(WAITING_FOR, null);
  }
}
