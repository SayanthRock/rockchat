// ROCK AI default profile picture for all users (built into the app,
// no per-user/Firestore setup): public/rock-ai.svg — blue-purple
// gradient circle with bold white "AI".
export default function RockAiAvatar({ size = 40, className }: { size?: number; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/rock-ai.svg" alt="ROCK AI" width={size} height={size} className={className}
      style={{ flex: "none", borderRadius: "50%", display: "block", objectFit: "cover" }} />
  );
}
