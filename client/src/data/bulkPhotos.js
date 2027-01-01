import bedsheetPack from "../assets/bulk/bedsheet-gift-pack.webp";
import comforter from "../assets/bulk/reversible-comforter.webp";
import blanket from "../assets/bulk/folded-blanket.webp";

// Our own product photos, copied here so that removing a product never breaks the card: [src, alt, altHi].
export const BULK_PHOTOS = {
  donation: [blanket, "Folded blanket", "तह किया हुआ कंबल"],
  gifting: [bedsheetPack, "Bedsheet set in its gift pack", "गिफ्ट पैक में बेडशीट सेट"],
  comforter: [comforter, "Comforter showing both sides", "कंफर्टर के दोनों साइड"],
};
