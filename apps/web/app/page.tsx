// Chat route ("/"). This server component is only a static shell; the whole
// chat experience (list, thread, streaming) lives in the client component
// because it talks to the API on another origin and consumes an SSE stream.
import { ChatPage } from "@/components/chat/ChatPage";

export default function Page() {
  return <ChatPage />;
}
