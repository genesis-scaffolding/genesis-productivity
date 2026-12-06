import { ProfileDocument } from "@/components/ProfileDocument";

/**
 * The profile page.
 *
 * The page is served at `/profile`: the API's own route lives under
 * the version prefix (`/api/v1/profile`), so the page's path is free
 * and the two never meet.
 *
 * The page reads, edits and restores one markdown document, through
 * the shared component the life story uses as well.
 */
export function Profile() {
  return (
    <ProfileDocument
      target="profile"
      title="Profile"
      caption="Tell us about you. We use this to personalize your assistant."
      emptyHint="No profile yet. Write a few lines about yourself: your name, your timezone, what you do, anything that helps your assistant understand you. You can edit this any time."
    />
  );
}
