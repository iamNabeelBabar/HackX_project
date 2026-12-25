import { Suspense } from "react";
import Chat from "./chat";

export const metadata = {
  title: "Chat · ShadowByte AI",
  robots: { index: false, follow: false },
};

export default function ChatPage() {
  return (
    <Suspense fallback={<p className="m-auto">Opening chat…</p>}>
      <Chat />
    </Suspense>
  );
}
