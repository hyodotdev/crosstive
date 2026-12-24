// A `multipart/form-data` body that holds one file. `FormData` would change
// the line ends in the fields, which iOS and Android send as they are.

export function form(
  fields: Record<string, string>,
  field: string,
  fileName: string,
  mimeType: string,
  file: Blob,
): {contentType: string; body: Blob} {
  const random = crypto.getRandomValues(new Uint8Array(16));
  const boundary = `crosstive-${Array.from(random, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
  const start = Object.keys(fields)
    .sort()
    .map(
      (name) =>
        `--${boundary}\r\nContent-Disposition: form-data; name="${escaped(name)}"\r\n\r\n${fields[name]}\r\n`,
    );
  start.push(
    `--${boundary}\r\nContent-Disposition: form-data; name="${escaped(field)}"; `,
    `filename="${escaped(fileName)}"\r\nContent-Type: ${mimeType}\r\n\r\n`,
  );
  return {
    contentType: `multipart/form-data; boundary=${boundary}`,
    body: new Blob([...start, file, `\r\n--${boundary}--\r\n`]),
  };
}

/** Writes a name the way browsers do. */
const escaped = (name: string) =>
  name.replaceAll('\r', '%0D').replaceAll('\n', '%0A').replaceAll('"', '%22');
