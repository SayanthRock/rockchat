// ROCK AI default profile picture for all users (built into the app,
// no per-user/Firestore setup): public/rock-ai.svg — blue-purple
// gradient circle with bold white "AI".
export default function RockAiAvatar({ size = 40, className }: { size?: number; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/rock-ai.svg" alt="ROCK AI" width={size} height={size}
      className={className ? `rock-ai-avatar ${className}` : "rock-ai-avatar"}
      style={{
        // Explicit CSS size: a global `.conversation img{width:100%;height:100%}`
        // rule otherwise stretches this avatar into a wide oval in list rows.
        width: size, height: size, minWidth: size, aspectRatio: "1 / 1",
        flex: "none", borderRadius: "50%", display: "block", objectFit: "cover",
      }} />
  );
}
