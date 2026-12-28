// Prints, as JSON, the newest version of each package that was built for one
// `crosstive` version: `node -e <this> <registry> <crosstive> <package>...`.
// A package the registry does not answer for is left out.
const [registry, runtime, ...names] = process.argv.slice(1);
const line = (version) => /^(\d+\.\d+)\.(\d+)$/.exec(version) ?? [];
const [, series, base] = line(runtime);

async function newest(name) {
  const url = `${registry.replace(/\/$/, "")}/${name.replace("/", "%2F")}`;
  const response = await fetch(url, {
    headers: { accept: "application/vnd.npm.install-v1+json" },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(String(response.status));
  const { versions } = await response.json();
  let patch = Number(base);
  for (const [version, { deprecated, peerDependencies }] of Object.entries(
    versions,
  )) {
    const [, itsSeries, itsPatch] = line(version);
    if (itsSeries !== series || deprecated) continue;
    if (peerDependencies?.crosstive !== runtime) continue;
    patch = Math.max(patch, Number(itsPatch));
  }
  return [name, `${series}.${patch}`];
}

Promise.allSettled(names.map(newest)).then((results) => {
  const found = results.filter((one) => one.status === "fulfilled");
  console.log(
    JSON.stringify(Object.fromEntries(found.map((one) => one.value))),
  );
});
