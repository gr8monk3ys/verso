type Option = { id: number; name: string; city: string };

/**
 * The venues of a <select>. A few are listed as they come; once there are too
 * many to scan they are grouped by city, which is what a visitor knows.
 */
export function VenueOptions({ venues }: { venues: Option[] }) {
  if (venues.length <= 12) return venues.map((venue) => <Item key={venue.id} venue={venue} />);

  const cities = new Map<string, Option[]>();
  for (const venue of venues) {
    const city = venue.city || "Elsewhere";
    cities.set(city, [...(cities.get(city) ?? []), venue]);
  }
  return [...cities]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([city, here]) => (
      <optgroup key={city} label={city}>
        {here.map((venue) => (
          <Item key={venue.id} venue={venue} />
        ))}
      </optgroup>
    ));
}

const Item = ({ venue }: { venue: Option }) => <option value={venue.id}>{venue.name}</option>;
