/** A page of its own: a menu that sends what the user picks to the app around it. */
export const teaPage = `<!doctype html>
<html lang="en">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tea menu</title>
<style>
  :root { color-scheme: light dark; font: 17px/1.4 system-ui; }
  body { margin: 0; padding: 4px 0; }
  li { display: flex; align-items: center; gap: 12px; padding: 12px 0; border-bottom: 1px solid #8883; }
  ul { list-style: none; margin: 0; padding: 0; }
  b { flex: 1; font-weight: 600; }
  span { opacity: .6; }
  button { font: inherit; padding: 8px 16px; border: 0; border-radius: 99px; background: #0a7d5a; color: #fff; }
  footer { padding-top: 12px; opacity: .7; }
</style>
<ul></ul>
<footer>Nothing ordered yet</footer>
<script>
  const teas = { Barley: 3, Jasmine: 4, "Green plum": 5 };
  const list = document.querySelector("ul");
  for (const [name, price] of Object.entries(teas)) {
    const row = list.appendChild(document.createElement("li"));
    row.innerHTML = "<b>" + name + "</b><span>$" + price + "</span><button>Add</button>";
    const button = row.querySelector("button");
    button.setAttribute("aria-label", "Add " + name);
    button.onclick = () => crosstive.postMessage({ name, price });
  }
  addEventListener("message", ({ data }) => {
    document.querySelector("footer").textContent = data.status;
  });
</script>
</html>`;
