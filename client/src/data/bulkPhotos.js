import bedsheetPack from "../assets/bulk/bedsheet-gift-pack.webp";
import comforter from "../assets/bulk/reversible-comforter.webp";
import blanket from "../assets/bulk/folded-blanket.webp";
import bedsheet from "../assets/bulk/check-bedsheet.webp";
import quilt from "../assets/bulk/reversible-quilt.webp";

// Our own product photos, copied here so that removing a product never breaks the card: [src, alt, altHi].
export const BULK_PHOTOS = {
  donation: [blanket, "Folded blanket", "तह किया हुआ कंबल"],
  quilt: [quilt, "Check pattern quilt", "चेक डिज़ाइन की रजाई"],
  bedsheet: [bedsheet, "Check pattern bedsheet", "चेक डिज़ाइन की बेडशीट"],
  gifting: [bedsheetPack, "Bedsheet set in its gift pack", "गिफ्ट पैक में बेडशीट सेट"],
  comforter: [comforter, "Comforter showing both sides", "कंफर्टर के दोनों साइड"],
};
