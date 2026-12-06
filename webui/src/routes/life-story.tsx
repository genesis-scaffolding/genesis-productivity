import { ProfileDocument } from "@/components/ProfileDocument";

/**
 * The life story page.
 *
 * The page is the profile page with another target: the same
 * markdown store, the same editor, the same history, and a document
 * of its own on disk.
 */
export function LifeStory() {
  return (
    <ProfileDocument
      target="life_story"
      title="Life Story"
      caption="Share your history. It helps your assistant respond with appropriate care when the conversation turns personal."
      emptyHint="No life story yet. If you would like, share what shaped you: significant experiences, relationships, anything that helps your assistant understand where you are coming from. Completely optional, and you can edit or delete this any time."
    />
  );
}
