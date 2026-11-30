import { renderAppIcon } from "@/lib/app-icon";

export const runtime = "edge";

export function GET() {
  return renderAppIcon(512, false);
}
