# @crosstive/pdf

PDF files in a React Native app: shown in a view, read as text, and saved as
pictures. PDFKit on iOS, Android's own `PdfRenderer`, and pdf.js on the web.

**Works on:** iOS, Android, Web.

```tsx
import { PdfView } from "@crosstive/pdf";

export function Contract() {
  return (
    <PdfView
      style={{ flex: 1 }}
      uri="https://example.com/contract.pdf"
      onPageChanged={({ page, pageCount }) => console.log(page + 1, pageCount)}
    />
  );
}
```

## Install

```bash
npx crosstive add pdf
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/pdf). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/pdf/generated/reference.md),
which is generated from the module's Rust spec.
