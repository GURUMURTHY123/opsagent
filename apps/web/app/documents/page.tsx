// Documents route ("/documents"). Static server shell around the client page
// that lists, uploads, deletes and test-searches PDF documents.
import { DocumentsPage } from "@/components/DocumentsPage";

export default function Page() {
  return <DocumentsPage />;
}
