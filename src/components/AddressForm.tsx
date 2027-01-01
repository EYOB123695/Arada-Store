"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Field, SelectField } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { formatMoney } from "@/lib/money";

const SUB_CITIES = [
  "Addis Ketema", "Akaky Kaliti", "Arada", "Bole", "Gullele", "Kirkos",
  "Kolfe Keranio", "Lemi Kura", "Lideta", "Nifas Silk-Lafto", "Yeka",
];

const schema = z.object({
  name: z.string().trim().min(2, "Enter the name of the person who receives the order."),
  phone: z.string().trim().regex(/^0[79]\d{8}$/, "Enter 10 digits that start with 09 or 07."),
  subCity: z.string().min(1, "Choose a sub-city."),
  addressLine: z.string().trim().min(5, "Enter a street, building or landmark.").max(200, "Use at most 200 characters."),
});

export type Address = z.infer<typeof schema>;

interface AddressFormProps {
  name: string;
  /** In santim, for the button. */
  total: number;
  error: string | null;
  disabled?: boolean;
  /** The button stays busy until this is done. */
  onPay: (address: Address) => Promise<void>;
}

/** Asks where the order goes and leads to the payment. For the cart and for flash sales. */
export default function AddressForm({ name, total, error, disabled = false, onPay }: AddressFormProps) {
  const { register, handleSubmit, formState } = useForm<Address>({
    resolver: zodResolver(schema),
    defaultValues: { name, phone: "", subCity: "", addressLine: "" },
  });
  const { errors, isSubmitting } = formState;

  return (
    <form noValidate onSubmit={handleSubmit(onPay)} className="max-w-xl space-y-6">
      <h2 className="text-xl font-semibold">Where should it go?</h2>
      <Field label="Name" autoComplete="name" error={errors.name?.message} {...register("name")} />
      <Field
        label="Phone number"
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        placeholder="0911234567"
        error={errors.phone?.message}
        {...register("phone")}
      />
      <SelectField label="Sub-city" error={errors.subCity?.message} {...register("subCity")}>
        <option value="">Choose one</option>
        {SUB_CITIES.map((name) => (
          <option key={name}>{name}</option>
        ))}
      </SelectField>
      <Field
        label="Address"
        autoComplete="street-address"
        hint="Street, building, or a landmark the driver will know."
        error={errors.addressLine?.message}
        {...register("addressLine")}
      />
      <div className="space-y-3 pt-2">
        {error && <Notice>{error}</Notice>}
        <Button type="submit" size="lg" className="w-full" disabled={isSubmitting || disabled}>
          {isSubmitting ? "Opening the payment page…" : `Pay ${formatMoney(total)}`}
        </Button>
        <p className="text-muted-foreground">You pay on Chapa’s page with Telebirr, CBE Birr or a card, then come back here.</p>
      </div>
    </form>
  );
}
