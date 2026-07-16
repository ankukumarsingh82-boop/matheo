import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueries } from '@tanstack/react-query';
import { Bell, Megaphone, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import MathText from '@/components/MathText';
import { fetchStudentClassPortal, type StudentClassSummary } from '@/lib/queries';
import { getUnreadCount, markAllSeen, subscribeToUnread } from '@/lib/unread-store';

type AnnouncementItem = {
  id: string;
  classId: string;
  className: string;
  subject: string;
  title: string;
  body: string;
  pinned: boolean;
  publishedAt: string;
};

function formatDate(value: string) {
  return new Date(value).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function DashboardAnnouncements({ classes }: { classes: StudentClassSummary[] }) {
  const [open, setOpen] = useState(false);
  const [, setUnreadVersion] = useState(0);
  const portals = useQueries({
    queries: classes.map((classRoom) => ({
      queryKey: ['student-class-portal', classRoom.id],
      queryFn: () => fetchStudentClassPortal(classRoom.id),
    })),
  });
  const announcements = portals.flatMap((portal, index) => {
    const classRoom = classes[index];
    if (!classRoom || !portal.data) return [];
    return portal.data.announcements.map((announcement): AnnouncementItem => ({
      ...announcement,
      classId: classRoom.id,
      className: classRoom.name,
      subject: classRoom.subject,
    }));
  }).sort((a, b) => Number(b.pinned) - Number(a.pinned) || Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  const unreadCount = announcements.length
    ? classes.reduce((total, classRoom) => {
      const ids = announcements.filter((item) => item.classId === classRoom.id).map((item) => item.id);
      return total + getUnreadCount(classRoom.id, ids);
    }, 0)
    : classes.reduce((total, classRoom) => total + classRoom.announcementCount, 0);

  useEffect(() => subscribeToUnread(() => setUnreadVersion((version) => version + 1)), []);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = '';
    };
  }, [open]);

  const close = () => {
    for (const classRoom of classes) {
      markAllSeen(
        classRoom.id,
        announcements.filter((item) => item.classId === classRoom.id).map((item) => item.id),
      );
    }
    setOpen(false);
  };

  return (
    <>
      <span className="dashboard-announcements__trigger-wrap">
        <Button aria-label="Announcements" onClick={() => setOpen(true)} size="icon" variant="ghost">
          <Bell size={18} />
        </Button>
        {unreadCount > 0 ? (
          <span className="dashboard-announcements__count" aria-label={`${unreadCount} announcements`}>
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        ) : null}
      </span>

      {open ? createPortal(
        <div className="dashboard-announcements__overlay" onMouseDown={close}>
          <section
            aria-labelledby="dashboard-announcements-title"
            aria-modal="true"
            className="dashboard-announcements__modal"
            onMouseDown={(event) => event.stopPropagation()}
            role="dialog"
          >
            <header className="dashboard-announcements__header">
              <div className="dashboard-announcements__heading">
                <span className="dashboard-announcements__icon"><Megaphone size={18} /></span>
                <div>
                  <span>Class updates</span>
                  <h2 id="dashboard-announcements-title">Announcements</h2>
                </div>
              </div>
              <button aria-label="Close announcements" className="dashboard-announcements__close" onClick={close} type="button">
                <X size={18} />
              </button>
            </header>

            <ScrollArea className="dashboard-announcements__scroll" scrollbars="vertical">
              <div className="dashboard-announcements__list">
                {portals.some((portal) => portal.isLoading) ? (
                  <div className="dashboard-announcements__status">Loading announcements...</div>
                ) : null}
                {portals.some((portal) => portal.isError) ? (
                  <div className="dashboard-announcements__status">Some announcements could not be loaded.</div>
                ) : null}
                {!portals.some((portal) => portal.isLoading) && announcements.length === 0 ? (
                  <div className="dashboard-announcements__status">No announcements yet.</div>
                ) : null}
                {announcements.map((announcement) => (
                  <article className="dashboard-announcement" key={`${announcement.classId}-${announcement.id}`}>
                    <div className="dashboard-announcement__meta">
                      <span>{announcement.subject || announcement.className}</span>
                      <span>{formatDate(announcement.publishedAt)}</span>
                    </div>
                    <div className="dashboard-announcement__title">
                      <MathText text={announcement.title} />
                      {announcement.pinned ? <span className="dashboard-announcement__pinned">Pinned</span> : null}
                    </div>
                    <div className="dashboard-announcement__body"><MathText text={announcement.body} /></div>
                    <div className="dashboard-announcement__class">{announcement.className}</div>
                  </article>
                ))}
              </div>
            </ScrollArea>
          </section>
        </div>,
        document.body,
      ) : null}
    </>
  );
}
