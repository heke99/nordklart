import type { Metadata } from "next";
import { MarketingInfoPage } from "@/components/marketing/MarketingInfoPage";

export const metadata: Metadata = {
  title: "Ångerrätt – Nordklart",
  description:
    "Information om ångerrätt för Nordklarts digitala tjänster och engångsköp.",
};

export default function AngerrattPage() {
  return (
    <MarketingInfoPage
      showLegalEntity
      eyebrow="Juridik"
      title="Ångerrätt"
      description="När du köper en tjänst för din näringsverksamhet styr avtalet om du får ångra köpet. Avtalsvillkor kan inte begränsa rättigheter som du har enligt tvingande lag."
      sections={[
        {
          title: "Om du handlar som konsument",
          body: "Om du som privatperson handlar huvudsakligen utanför din näringsverksamhet har du normalt 14 dagar på dig att ångra ett distansavtal om en tjänst. Fristen räknas från avtalets ingående, men börjar först när du fått föreskriven information om ångerrätten. Det finns undantag, bland annat för helt utförda tjänster och digitalt innehåll när lagens särskilda villkor är uppfyllda.",
        },
        {
          title: "Digital tjänst",
          body: "Nordklart levereras digitalt. För vissa flöden kan tjänsten börja användas direkt efter att konto skapats, betalning genomförts eller åtkomst aktiverats.",
          points: [
            "Tydlig information visas innan köp",
            "Åtkomst och leverans loggas",
            "Köpta exportpaket och utförda tjänster kan omfattas av särskilda villkor",
          ],
        },
        {
          title: "Bokslut engångsköp",
          body: "För bokslut som engångsköp ska kunden se vad som ingår, vilken period köpet gäller och hur åtkomst/export hanteras innan köpet bekräftas.",
        },
        {
          title: "Kontakt",
          body: "Om du vill ångra köpet kan du skicka ett tydligt meddelande till Nordklart via kontaktsidan nedan. Ange gärna namn, e-post och vilket köp det gäller så att vi kan hitta ditt avtal.",
        },
      ]}
    />
  );
}
