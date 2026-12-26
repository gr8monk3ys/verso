import { useEffect } from "react";
import { useLocalSearchParams } from "expo-router";
import { useBack } from "../../pieces";
import { Sighting } from "../../screens/Sighting";
import { useVerso } from "../../verso";

/** One Sighting as this phone keeps it, with or without signal. */
export default function EntryPage() {
  const { key } = useLocalSearchParams<{ key: string }>();
  const back = useBack();
  const entry = useVerso().entries.find((item) => item.key === key);
  // Gone from the web, or removed here: nothing is left to show.
  const gone = !entry;
  useEffect(() => {
    if (gone) back();
  }, [gone]);
  return entry ? <Sighting entry={entry} onClose={back} /> : null;
}
