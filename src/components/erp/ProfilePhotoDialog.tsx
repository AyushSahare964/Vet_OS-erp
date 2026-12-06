import { useState } from "react";
import { Camera } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { UserAvatar } from "@/components/erp/UserAvatar";
import { useErp } from "@/lib/erp/store";
import { readAsDataUrl, resizeImage } from "@/lib/utils/imageUpload";
import { setMyAvatarFn } from "@/lib/mongodb/serverFns/profilePhoto";

/** Preview + upload/change/remove of the signed-in user's own photo. Used in the profile menu popup and the Hospital page. */
export function ProfilePhotoEditor({ size = 96 }: { size?: number }) {
  const { currentUser, refreshCurrentUser } = useErp();
  const [busy, setBusy] = useState(false);
  const save = async (url: string) => {
    setBusy(true);
    try {
      await setMyAvatarFn({ data: { avatarUrl: url } });
      await refreshCurrentUser();
      toast.success(url ? "Profile photo saved." : "Profile photo removed.");
    } catch (e: any) {
      toast.error(e.message || "Could not save the photo.");
    } finally {
      setBusy(false);
    }
  };
  const pick = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) return void toast.error("Choose an image file.");
    try {
      await save(await resizeImage(await readAsDataUrl(file), 320));
    } catch (e: any) {
      toast.error(e.message || "Could not read this image.");
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-4">
      <UserAvatar src={currentUser?.avatarUrl} size={size} label="Your profile photo" />
      <div className="flex items-center gap-2">
        <label className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-bold hover:bg-muted ${busy ? "pointer-events-none opacity-60" : ""}`}>
          <Camera className="size-3.5" aria-hidden="true" /> {currentUser?.avatarUrl ? "Change photo" : "Upload photo"}
          <input type="file" accept="image/*" className="sr-only" disabled={busy} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {currentUser?.avatarUrl && (
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => void save("")} className="text-xs text-destructive">Remove</Button>
        )}
      </div>
    </div>
  );
}

export function ProfilePhotoDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Profile photo</DialogTitle>
          <DialogDescription>Shown on your dashboard welcome card and the top bar. Only you see your own photo on your account.</DialogDescription>
        </DialogHeader>
        <div className="py-2"><ProfilePhotoEditor size={112} /></div>
      </DialogContent>
    </Dialog>
  );
}
