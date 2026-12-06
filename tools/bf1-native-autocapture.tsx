// Optional finite fallback for Apps whose source-admission API cannot acknowledge
// revisions. Uses the documented screenshotRef on the App's rendered UI, not HTML.
import * as S from "scripting";
import { Navigation, Script, ScreenshotMaker, useEffect, useRef, VStack } from "scripting";
import { prepareCase, FixtureParameters } from "./bf1-native-fixture";
type Options = { endpoint: string; token: string; cases: string[] };
function Capture({ children, id, options }: { children: any; id: string; options: Options }) {
  const screenshot = useRef<ScreenshotMaker>(null), dismiss = Navigation.useDismiss();
  useEffect(() => {
    const timer = setTimeout(async () => {
      try {
        const image = screenshot.current?.screenshot(), data = image?.toPNGData();
        if (!data) throw new Error("Rendered view is unavailable");
        const response = await fetch(options.endpoint + "/capture/" + id, { method: "POST", headers: { "Content-Type": "application/json", "X-BF-Token": options.token }, body: JSON.stringify({ png: data.toBase64String() }) });
        if (!response.ok) throw new Error("Capture receiver refused the image");
        console.log("BF_CAPTURED " + id);
      } catch (error) { console.error("BF_CAPTURE_FAILED " + id, String(error)); }
      finally { dismiss(); }
    }, 1600);
    return () => clearTimeout(timer);
  }, []);
  return <VStack spacing={0} frame={{ maxWidth: "infinity", maxHeight: "infinity" }} screenshotRef={screenshot}>{children}</VStack>;
}
export async function captureAll(options: Options) {
  for (const id of options.cases) {
    const parameters: FixtureParameters = { page: id, inlineSheet: true };
    if (id.endsWith("-dark")) { parameters.page = id.slice(0, -5); parameters.dark = true; }
    else if (id.endsWith("-large")) { parameters.page = id.slice(0, -6); parameters.large = true; }
    else if (id.endsWith("-bfv")) { parameters.page = id.slice(0, -4); parameters.game = "bfv"; }
    else if (id.endsWith("-bottom")) { parameters.page = id.slice(0, -7); parameters.scrollToEnd = true; }
    const { session, element } = await prepareCase(parameters);
    try { await Navigation.present({ element: <Capture id={id} options={options}>{element}</Capture>, modalPresentationStyle: "fullScreen" }); }
    finally { session.dispose(); }
  }
  console.log("BF_CAPTURE_BATCH_DONE");
  Script.exit();
}
