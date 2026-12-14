import "server-only";
import { all, db } from "@/lib/db";
import * as store from "./export-store.mjs";
import { csvDocument } from "@/lib/csv.mjs";

/**
 * Full data export, from day one (§8, G1).
 *
 * Deliberately generous: every sighting carries the external identifiers the
 * catalogue was reconciled against, so the file is useful somewhere that isn't
 * Verso. An archive you can't take with you isn't a permanent record, it's a
 * hostage — and the reconciliation work in §10.2 is exactly what makes a
 * portable export possible.
 */

type ExportRow = {
  sighting_id: number;
  seen_on: string | null;
  date_precision: string;
  logged_at: string;
  title: string;
  artist: string;
  date_display: string;
  medium: string;
  venue: string | null;
  exhibition: string | null;
  rating_out_of_5: number | null;
  review: string | null;
  private_note: string | null;
  tags: string | null;
  encounter: string;
  source: string;
  is_private: number;
  wikidata_qid: string | null;
  met_object_id: string | null;
  accession_number: string | null;
  verso_work_slug: string;
};

export async function exportRows(userId: number): Promise<ExportRow[]> {
  return (await store.exportRows(await db(), userId)) as ExportRow[];
}

const COLUMNS: (keyof ExportRow)[] = [
  "sighting_id", "seen_on", "date_precision", "logged_at", "title", "artist",
  "date_display", "medium", "venue", "exhibition", "rating_out_of_5", "review",
  "private_note", "tags", "encounter", "source", "is_private", "wikidata_qid",
  "met_object_id", "accession_number", "verso_work_slug",
];

export async function exportCsv(userId: number): Promise<string> {
  const rows = await exportRows(userId);
  return csvDocument(
    COLUMNS as string[],
    rows.map((row) => COLUMNS.map((column) => row[column])),
  );
}

export async function exportJson(userId: number, handle: string): Promise<string> {
  const sightings = await exportRows(userId);
  const listRows = await all<{ id: number; title: string; description: string; is_public: number }>(
    "SELECT id, title, description, is_public FROM lists WHERE user_id = ? ORDER BY id",
    userId,
  );
  const lists = await Promise.all(
    listRows.map(async (list) => ({
      title: list.title,
      description: list.description,
      public: Boolean(list.is_public),
      items: await all<{ title: string; artist_display: string; slug: string; wikidata_qid: string | null; note: string }>(
        `SELECT w.title, w.artist_display, w.slug, w.wikidata_qid, i.note
           FROM list_items i JOIN works w ON w.id = i.work_id
          WHERE i.list_id = ? ORDER BY i.position`,
        list.id,
      ),
    })),
  );

  const watchlist = await all<{ title: string; artist_display: string; slug: string; wikidata_qid: string | null }>(
    `SELECT w.title, w.artist_display, w.slug, w.wikidata_qid
       FROM watchlist wl JOIN works w ON w.id = wl.work_id
      WHERE wl.user_id = ? ORDER BY wl.created_at`,
    userId,
  );

  const favourites = await all<{ title: string; artist_display: string; slug: string; wikidata_qid: string | null; position: number }>(
    `SELECT w.title, w.artist_display, w.slug, w.wikidata_qid, f.position
       FROM favourites f JOIN works w ON w.id = f.work_id
      WHERE f.user_id = ? ORDER BY f.position`,
    userId,
  );

  return JSON.stringify(
    {
      format: store.EXPORT_FORMAT,
      exported_at: new Date().toISOString(),
      user: { handle },
      counts: {
        sightings: sightings.length,
        lists: lists.length,
        watchlist: watchlist.length,
        favourites: favourites.length,
      },
      sightings,
      lists,
      watchlist,
      favourites,
    },
    null,
    2,
  );
}
