import TailorForm from "./TailorForm";

export const dynamic = "force-dynamic";
// Applies to the server action used by the form (tailoring can take 30-90 s).
export const maxDuration = 300;

export default function TailorPage() {
  return <TailorForm defaultUsername={process.env.PROFILE_USERNAME ?? ""} />;
}
