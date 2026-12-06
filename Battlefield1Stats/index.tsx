import { Navigation, Script } from "scripting";
import { createSession } from "./runtime";
import { App } from "./ui/app";
async function main() {
  const session = createSession();
  try { await Navigation.present({ element: <App session={session} />, modalPresentationStyle: "fullScreen" }); }
  catch (error) { console.error("Battlefield Intel 无法启动", error); }
  finally { session.dispose(); Script.exit(); }
}
void main();
