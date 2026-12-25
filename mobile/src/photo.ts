import { Alert, Linking } from "react-native";
import { Directory, File, Paths } from "expo-file-system";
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
  // Android may close the app while the camera is open; this says whose photo it was.
  if (from === "camera") await store.set(WAITING_FOR, { key, since: Date.now() });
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

/**
 * The photo that was being taken when Android closed the app to make room for
 * the camera. Nobody is left to receive the camera's answer then, but the camera
 * has written the picture to the file it was given, in this app's cache.
 * Resolves true when a photo was saved.
 */
export async function finishInterruptedPhoto(store: Store): Promise<boolean> {
  const waiting = await store.setting<{ key: string; since: number }>(WAITING_FOR);
  if (!waiting) return false;
  const folder = new Directory(Paths.cache, "ImagePicker");
  const taken = (folder.exists ? folder.list() : [])
    .filter((entry): entry is File => entry instanceof File)
    // The file is made empty before the camera opens, and stays so if nothing is taken.
    .filter((file) => file.size > 0 && (file.lastModified ?? 0) >= waiting.since)
    .sort((a, b) => (b.lastModified ?? 0) - (a.lastModified ?? 0))[0];
  if (taken) await store.addPhoto(waiting.key, await keepPhoto(taken.uri));
  await store.set(WAITING_FOR, null);
  return Boolean(taken);
}
