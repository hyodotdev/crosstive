import type { LoadedPage } from "../pages";
import { metaOf } from "../pages";
import { cards, sections, site } from "../site";
import { Icon, type IconName } from "./Icon";
import { Platforms } from "./Platforms";

const GUIDES: [id: string, icon: IconName][] = [
  ["guides/navigation", "route"],
  ["getting-started/native-code", "code"],
  ["guides/libraries", "package"],
  ["guides/web", "browser"],
  ["guides/ai-assistants", "assistant"],
  ["getting-started/release", "upload"],
];

const MODULE_ICONS: Record<string, IconName> = {
  "modules/firebase-analytics": "list",
  "modules/google-mobile-ads": "package",
  "modules/firebase-crashlytics": "shield",
  "modules/firebase-messaging": "info",
  "modules/notifications": "info",
  "modules/store-review": "check",
  "modules/web-browser": "browser",
  "modules/sharing": "upload",
  "modules/document-picker": "upload",
  "modules/speech": "microphone",
  "modules/date-picker": "edit",
  "modules/video": "image",
  "modules/image": "image",
  "modules/screen-capture": "shield",
  "modules/screen-orientation": "phone",
  "modules/brightness": "light",
  "modules/network": "globe",
  "modules/keep-awake": "light",
  "modules/clipboard": "copy",
  "modules/kv": "storage",
  "modules/secure-store": "lock",
  "modules/crypto": "hash",
  "modules/device": "phone",
  "modules/application": "info",
  "modules/localization": "globe",
  "modules/system-ui": "palette",
  "modules/haptics": "vibrate",
  "modules/audio": "microphone",
  "modules/image-picker": "image",
  "modules/image-manipulator": "crop",
  "modules/media-library": "photos",
  "modules/location": "pin",
  "modules/apple-authentication": "person",
  "modules/tracking-transparency": "shield",
  "modules/in-app-updates": "download",
  "modules/file-system": "storage",
  "modules/video-thumbnails": "image",
  "modules/video-compressor": "crop",
  "modules/google-sign-in": "person",
  "modules/kakao-login": "person",
  "modules/naver-login": "person",
  "modules/transfer": "download",
  "modules/print": "copy",
  "modules/composer": "edit",
  "modules/barcode-scanner": "crop",
  "modules/calendar": "list",
  "modules/contacts": "person",
  "modules/sensors": "vibrate",
  "modules/sqlite": "storage",
  "modules/on-device-ai": "assistant",
  "modules/visual-effects": "sparkle",
  "modules/background-tasks": "clock",
  "modules/camera": "camera",
  "modules/app-integrity": "key",
  "modules/age-range": "person",
  "modules/speech-recognition": "microphone",
  "modules/intents": "phone",
  "modules/quick-actions": "ticket",
  "modules/symbols": "star",
  "modules/background-location": "pin",
  "modules/app-icon": "sparkle",
  "modules/controls": "list",
  "modules/passkeys": "key",
  "modules/maps": "map-pin",
  "modules/web-views": "app-window",
  "modules/document-scanner": "scan-line",
  "modules/text-recognition": "scan-text",
  "modules/translator": "languages",
  "modules/zip": "folder",
  "modules/share-receiver": "download",
  "modules/pdf": "file-text",
  "modules/bluetooth": "phone",
  "modules/nfc": "phone",
  "modules/health": "person",
  "modules/live-activities": "bell",
  "modules/widgets": "window",
  "modules/updates": "refresh",
  "modules/diagnostics": "check",
  "modules/sockets": "wifi",
  "modules/local-discovery": "wifi",
  "modules/live-photos": "photos",
  "modules/firebase-remote-config": "download",
  "modules/calls": "phone",
  "modules/payments": "receipt",
  "modules/alarms": "clock",
};

/** The sidebar's module groups; a group's tiles share one color. */
const moduleGroups = sections.filter(
  ({ tab, pages }) => tab === "Modules" && !pages.includes("modules/index"),
);

/** What a module is for. Its page also says which language implements it. */
const purposeOf = (id: string) =>
  metaOf(id).description.replace(/, implemented .*$/u, ".");

const QUICK_START = `npx crosstive create my-app
cd my-app
npm install
npm run ios`;

function QuickStart() {
  return (
    <section className="panel">
      <h2>Quick start</h2>
      <figure className="code">
        <figcaption>
          <span>Terminal</span>
          <button type="button" data-copy>
            Copy
          </button>
        </figcaption>
        <pre>
          <code>{QUICK_START}</code>
        </pre>
      </figure>
      <p>
        Use <code>npm run android</code> or <code>npm run web</code> for the
        others. Already have an app?{" "}
        <a href={metaOf("getting-started/existing-app").route}>
          Add Crosstive to it
        </a>
        .
      </p>
    </section>
  );
}

function Showcase() {
  return (
    <section className="panel showcase">
      <h2>One app, every screen</h2>
      <p>The example app on Android, an iPhone, and the web, from one code.</p>
      <a className="button" href={metaOf("playground").route}>
        Try it in your browser
        <Icon name="next" />
      </a>
      <img src="/devices.webp" alt="" width="1180" height="800" />
    </section>
  );
}

function LatestRelease() {
  const [card] = cards;
  return (
    <section>
      <h2>What's new</h2>
      <div className="panel latest">
        <div>
          <p className="release-line">
            <span className="version">{card.version}</span>
            <span>Latest release</span>
          </p>
          <h3>{card.title}</h3>
          <p dangerouslySetInnerHTML={{ __html: card.summary }} />
          <a className="button" href={`${metaOf("updates").route}#${card.id}`}>
            Read the release notes
            <Icon name="next" />
          </a>
        </div>
        {card.example && (
          <div dangerouslySetInnerHTML={{ __html: card.example }} />
        )}
      </div>
    </section>
  );
}

/** The first page: what Crosstive is, how to start, and where things are. */
export function Home({ page }: { page: LoadedPage }) {
  return (
    <div className="home">
      <h1>{site.tagline}</h1>
      <p className="lead">{page.meta.description}</p>
      <div className="panels">
        <QuickStart />
        <Showcase />
      </div>

      <article dangerouslySetInnerHTML={{ __html: page.html }} />

      <section>
        <h2>Build your app</h2>
        <ul className="tiles guides">
          {GUIDES.map(([id, icon]) => (
            <li key={id}>
              <a href={metaOf(id).route}>
                <Icon name={icon} />
                <strong>{metaOf(id).title}</strong>
                <span>{metaOf(id).description}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2>Explore the modules</h2>
        <p>
          Install one with <code>npx crosstive add</code>. Each one names the
          platforms it works on; with a dashed line, some of its members do not
          work there.{" "}
          <a href={`${metaOf("modules/index").route}#platforms`}>
            Compare them all
          </a>
          .
        </p>
        <ul className="tiles modules">
          {moduleGroups.flatMap(({ pages }, group) =>
            pages.map((id) => (
              <li key={id} data-group={group}>
                <a href={metaOf(id).route}>
                  <Icon name={MODULE_ICONS[id] ?? "package"} />
                  <strong>{metaOf(id).title}</strong>
                  <span>{purposeOf(id)}</span>
                  <Platforms support={metaOf(id).platforms!} />
                </a>
              </li>
            )),
          )}
        </ul>
      </section>

      <LatestRelease />
    </div>
  );
}
