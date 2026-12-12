import { releaseTag } from "../../lib/content.mjs";
import { cards, site, type ReleaseCard } from "../site";
import { Icon } from "./Icon";

const day = new Intl.DateTimeFormat("en-US", {
  dateStyle: "long",
  timeZone: "UTC",
});

const Html = ({ as: Tag, html }: { as: "p" | "li" | "div"; html: string }) => (
  <Tag dangerouslySetInnerHTML={{ __html: html }} />
);

function Package({ name }: { name: string }) {
  const npm = `https://www.npmjs.com/package/${name}`;
  return (
    <li>
      <a href={npm}>
        <code>{name}</code>
      </a>
    </li>
  );
}

function Card({ card, latest }: { card: ReleaseCard; latest: boolean }) {
  const release = `${site.repository}/releases/tag/${encodeURIComponent(releaseTag(card.version))}`;
  return (
    <section className="card" id={card.id}>
      <p className="release-line">
        <span className="version">{card.version}</span>
        {latest && <span className="latest-mark">Latest</span>}
        <time dateTime={card.date}>{day.format(new Date(card.date))}</time>
      </p>
      <h2>
        <a className="anchor" href={`#${card.id}`}>
          {card.title}
        </a>
      </h2>
      <Html as="p" html={card.summary} />
      <p className="card-links">
        <a href={release}>
          <Icon name="github" />
          Release on GitHub
        </a>
        <a href={`https://www.npmjs.com/package/crosstive/v/${card.version}`}>
          <Icon name="package" />
          crosstive on npm
        </a>
        <a href="/guides/upgrading">
          <Icon name="upload" />
          Upgrade an app
        </a>
      </p>
      {card.example && <Html as="div" html={card.example} />}
      {card.sections.map((section) => (
        <div key={section.title}>
          <h3>{section.title}</h3>
          <ul>
            {section.items.map((item) => (
              <Html as="li" key={item} html={item} />
            ))}
          </ul>
        </div>
      ))}
      <h3>
        <a href={release}>Package Releases {card.version}</a>
      </h3>
      <ul className="packages">
        {card.packages.map((name) => (
          <Package key={name} name={name} />
        ))}
      </ul>
    </section>
  );
}

/** Release note cards, newest first. */
export function ReleaseCards() {
  return (
    <div>
      {cards.map((card, index) => (
        <Card key={card.id} card={card} latest={index === 0} />
      ))}
    </div>
  );
}
