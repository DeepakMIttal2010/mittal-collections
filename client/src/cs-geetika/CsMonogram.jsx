import { PHOTO_SRC, PROFILE } from "./content";

// "GM" monogram. When a real professional photograph is supplied through
// PHOTO_SRC (content.js) it fills the same circular frame instead.
function CsMonogram({ className = "" }) {
  return (
    <div className={`cs-monogram ${className}`} role="img" aria-label={`${PROFILE.name} monogram`}>
      {PHOTO_SRC ? (
        <img src={PHOTO_SRC} alt={PROFILE.name} width="320" height="320" />
      ) : (
        <span
          className="cs-serif select-none font-semibold leading-none"
          style={{ fontSize: "clamp(3rem, 9vw, 5.5rem)", letterSpacing: "0.04em" }}
          aria-hidden="true"
        >
          GM
        </span>
      )}
    </div>
  );
}

export default CsMonogram;
