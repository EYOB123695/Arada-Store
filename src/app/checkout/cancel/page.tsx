import Link from "next/link";
import MessagePage from "@/components/MessagePage";
import { Button } from "@/components/ui/button";

export default function CheckoutCancelPage() {
  return (
    <MessagePage
      title="Payment cancelled"
      actions={
        <Button asChild>
          <Link href="/cart">Back to your cart</Link>
        </Button>
      }
    >
      <p>You have not been charged. Everything is still in your cart.</p>
    </MessagePage>
  );
}
