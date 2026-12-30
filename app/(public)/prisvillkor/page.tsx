import type { Metadata } from "next";
import { MarketingInfoPage } from "@/components/marketing/MarketingInfoPage";

export const metadata: Metadata = {
  title: "Prisvillkor – Nordklart",
  description:
    "Prisvillkor för Nordklarts abonnemang, tilläggstjänster och engångsköp: fakturering, prisändringar, uppgradering, nedgradering och uppsägning.",
};

export default function PrisvillkorPage() {
  return (
    <MarketingInfoPage
      showLegalEntity
      eyebrow="Juridik"
      title="Prisvillkor"
      description="Dessa villkor beskriver hur priser, betalning och ändringar av abonnemang fungerar i Nordklart. Se de villkor som gäller för ditt avtal. Tvingande lag har företräde framför avtalsvillkoren."
      sections={[
        {
          title: "Abonnemang och betalning",
          body: "Abonnemang tecknas per företag och faktureras i förskott per månad eller år via vår betalleverantör (Stripe). Priser anges exklusive moms om inget annat sägs.",
          points: [
            "Betalning sker med kort eller faktura enligt vald plan",
            "Kvitton och betalningshistorik finns i kontoinställningarna",
            "Utebliven betalning kan efter påminnelse leda till begränsad funktionalitet",
          ],
        },
        {
          title: "Uppgradering, nedgradering och uppsägning",
          body: "Du kan begära planbyte eller uppsägning när som helst. Nordklart granskar begäran. Ett godkänt planbyte gäller från nästa faktureringsperiod. Du ser datumet i faktureringsinställningarna när bytet har schemalagts.",
          points: [
            "Vid planbyte behåller du nuvarande pris perioden ut. Det nya priset faktureras i förskott från nästa period.",
            "Ett planbyte under provperioden ändrar inte när provperioden slutar.",
            "Om perioden hinner löpa ut före handläggningen behöver vi stämma av datum och eventuell debitering med dig.",
            "Begär uppsägning i faktureringsinställningarna. Du har ingen bindningstid utöver innevarande period.",
            "Vid uppsägning behåller du läsåtkomst till din bokföring enligt arkiveringsvillkoren",
            "Bokföringsdata kan alltid exporteras (SIE med flera format) före och efter uppsägning",
          ],
        },
        {
          title: "Tilläggstjänster och engångsköp",
          body: "Vissa funktioner säljs som tillägg (t.ex. Bankgiro-hantering) eller engångsköp (t.ex. bokslutspaket). Vad som ingår, pris och period visas alltid innan köpet bekräftas.",
        },
        {
          title: "Prisändringar",
          body: "Prisändringar meddelas minst 30 dagar i förväg och gäller från nästa betalperiod. Vid prishöjning kan du säga upp abonnemanget innan ändringen träder i kraft.",
        },
        {
          title: "Byråer",
          body: "Redovisningsbyråer har separata byråvillkor med klientbaserad prissättning. Kontakta oss för byråavtal.",
        },
        {
          title: "Externa avtal ingår inte",
          body: "Vissa integrationer kräver egna avtal med tredje part som inte ingår i Nordklart-abonnemanget och betalas separat till respektive leverantör.",
          points: [
            "Bankgiro/Autogiro tecknas via din bank",
            "Peppol e-faktura i produktion kräver avtal med en accesspunkt",
            "Fakturafinansiering kräver avtal med finansieringspartnern",
          ],
        },
      ]}
    />
  );
}
