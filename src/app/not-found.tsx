import Link from "next/link";
import MessagePage from "@/components/MessagePage";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <MessagePage
      title="Nothing at this address"
      actions={
        <Button asChild>
          <Link href="/#products">Show everything</Link>
        </Button>
      }
    >
      <p>The product may have left the shop, or the link has a typing mistake.</p>
    </MessagePage>
  );
}
