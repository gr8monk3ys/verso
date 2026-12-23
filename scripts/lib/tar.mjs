/**
 * The files inside a tar stream, one at a time, without unpacking it to disk.
 * The Art Institute's data is 125 MB as published and 2.75 GB as loose files.
 *
 * shortcut: reads plain names only; a name over 100 characters comes back cut. Nothing we read has one.
 *
 * @param {AsyncIterable<Buffer>} stream
 * @param {(name: string) => boolean} wanted
 */
export async function* tarFiles(stream, wanted) {
  const source = stream[Symbol.asyncIterator]();
  let held = Buffer.alloc(0);
  const take = async (size) => {
    const parts = [held];
    let length = held.length;
    while (length < size) {
      const { value, done } = await source.next();
      if (done) throw new Error("the archive ends too early");
      parts.push(value);
      length += value.length;
    }
    const all = parts.length > 1 ? Buffer.concat(parts) : held;
    held = all.subarray(size);
    return all.subarray(0, size);
  };

  for (;;) {
    const header = await take(512);
    // An archive ends with blocks of zeros.
    if (header[0] === 0) return;
    const text = (from, to) => header.toString("utf8", from, to).split("\0")[0].trim();
    const size = parseInt(text(124, 136) || "0", 8);
    const body = await take(Math.ceil(size / 512) * 512);
    const name = text(345, 500) && text(257, 262) === "ustar" ? `${text(345, 500)}/${text(0, 100)}` : text(0, 100);
    if ("0\0".includes(String.fromCharCode(header[156])) && wanted(name)) yield { name, body: body.subarray(0, size) };
  }
}
