// Raid Bosses — LOADER para o Scriptable.
// Cole SÓ este arquivo no Scriptable, uma única vez. Ele baixa o script de verdade
// (raid-bosses.js) do GitHub a cada execução e roda. Para mudar o widget, basta
// alterar o arquivo no GitHub: o Scriptable não precisa ser tocado de novo.
// Sem internet, usa a última cópia baixada.

const SCRIPT_URL =
  "https://raw.githubusercontent.com/gulugds/testapp/main/scriptable/raid-bosses.js";

const lfm = FileManager.local();
const localCopy = lfm.joinPath(lfm.documentsDirectory(), "raid-bosses-remote.js");

let code = null;
try {
  const req = new Request(SCRIPT_URL);
  req.timeoutInterval = 10;
  const text = await req.loadString();
  if (req.response.statusCode === 200 && text.includes("Script.setWidget")) {
    code = text;
    lfm.writeString(localCopy, code);
  } else {
    console.log(`GitHub respondeu ${req.response.statusCode}; usando cópia local`);
  }
} catch (e) {
  console.log("Sem acesso ao GitHub (" + e + "); usando cópia local");
}
if (!code && lfm.fileExists(localCopy)) code = lfm.readString(localCopy);

if (code) {
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  await new AsyncFunction(code)();
} else {
  const w = new ListWidget();
  w.backgroundColor = new Color("#111318");
  const t = w.addText("Não consegui baixar o script do GitHub");
  t.font = Font.systemFont(11);
  t.textColor = Color.gray();
  Script.setWidget(w);
  if (!config.runsInWidget) await w.presentSmall();
  Script.complete();
}
