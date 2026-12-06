import { Combobox, Select } from '@/components/ui/ValuePicker.tsx';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Bookmark, MessageSquare, Plus } from 'lucide-react';
import { apiRequest } from '@/lib/api.ts';
import { useAuthStore } from '@/stores/authStore.ts';
import { Button } from '@/components/ui/Button.tsx';
import { Card } from '@/components/ui/Card.tsx';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog.tsx';
import { Input } from '@/components/ui/Input.tsx';
import { Modal } from '@/components/ui/Modal.tsx';
import { toast } from 'sonner';

type Author = { username: string; display_name: string };
type Community = { id: string; name: string; slug: string; isMember: boolean; role?: string };
type Post = {
  id: string;
  author_id: string;
  post_type: string;
  community_hidden: boolean;
  community?: Community | null;
  title: string | null;
  content: string;
  code_snippet: string | null;
  media_url: string | null;
  author: Author | null;
  created_at: string;
  likes_count: number;
  comments_count: number;
  vote: number;
  bookmarked: boolean;
  tags: string[];
};
type Comment = {
  id: string;
  author: Author | null;
  author_id: string;
  content: string;
  replies: Comment[];
};
const pageSize = 20;

export function FeedPage() {
  const [params] = useSearchParams();
  const slug = params.get('community');
  const cache = useQueryClient();
  const [type, setType] = useState('all');
  const [moderation, setModeration] = useState(false);
  const [sort, setSort] = useState('new');
  const [compose, setCompose] = useState(false);
  const communities = useQuery({
    queryKey: ['feed-communities'],
    queryFn: ({ signal }) => apiRequest<Community[]>('/feed/communities', { signal }),
  });
  const community = communities.data?.find((item) => item.slug === slug);
  const moderator = community?.role === 'admin' || community?.role === 'moderator';
  const showModeration = moderator && moderation;
  const posts = useInfiniteQuery({
    queryKey: ['feed-posts', community?.id, type, sort, showModeration],
    enabled: !slug || Boolean(community),
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      apiRequest<Post[]>(
        `/feed/posts?feedType=${type}&sort=${sort}&moderation=${showModeration}&limit=${pageSize}&offset=${pageParam}${community ? `&communityId=${community.id}` : ''}`,
        { signal },
      ),
    getNextPageParam: (last, pages) =>
      last.length === pageSize ? pages.length * pageSize : undefined,
  });
  const refresh = () => {
    void cache.invalidateQueries({ queryKey: ['feed-posts'] });
  };
  const items = [
    ...new Map((posts.data?.pages.flat() ?? []).map((post) => [post.id, post])).values(),
  ];
  return (
    <div className="workspace-page mx-auto max-w-4xl">
      <header className="workspace-page-header">
        <div>
          <h1>{community?.name ?? 'Feed'}</h1>
          <p>Ask a question, share something you learned, or join a discussion.</p>
        </div>
        {(!slug || community?.isMember) && (
          <Button onClick={() => setCompose(!compose)} aria-expanded={compose}>
            <Plus size={16} />
            New post
          </Button>
        )}
      </header>
      {moderator && (
        <div>
          <Button
            variant="secondary"
            size="sm"
            aria-pressed={showModeration}
            onClick={() => setModeration(!moderation)}
          >
            {showModeration ? 'Back to community feed' : 'Review hidden posts'}
          </Button>
        </div>
      )}
      {compose && (
        <PostForm
          communities={communities.data ?? []}
          selected={community?.id}
          onSave={() => {
            setCompose(false);
            refresh();
          }}
          onCancel={() => setCompose(false)}
        />
      )}
      <div className="flex flex-wrap gap-2">
        <label className="grid flex-1 gap-1">
          Show
          <Select
            value={type}
            onValueChange={setType}
            compact
            className="min-w-36"
            options={[
              { value: 'all', label: 'All posts' },
              { value: 'doubts', label: 'Questions' },
              { value: 'projects', label: 'Projects' },
              { value: 'milestones', label: 'Milestones' },
              { value: 'resources', label: 'Resources' },
              { value: 'bookmarks', label: 'Bookmarks' },
            ]}
          />
        </label>
        <label className="grid flex-1 gap-1">
          Sort
          <Select
            value={sort}
            onValueChange={setSort}
            compact
            className="min-w-36"
            options={[
              { value: 'new', label: 'New' },
              { value: 'popular', label: 'Popular' },
              { value: 'relevant', label: 'Relevant to my communities' },
            ]}
          />
        </label>
      </div>
      {(posts.error || communities.error) && (
        <p role="alert" className="text-danger">
          {posts.error?.message || communities.error?.message}
        </p>
      )}
      {slug && communities.isSuccess && !community && (
        <p role="alert">
          This community is unavailable.{' '}
          <Link className="text-primary" to="/communities">
            Browse communities
          </Link>
        </p>
      )}
      {posts.isFetching && !items.length && <p role="status">Loading posts…</p>}
      {posts.isSuccess && !items.length && (
        <Card className="p-6 text-text-secondary">No posts in this view.</Card>
      )}
      {items.map((post) => (
        <PostCard post={post} key={post.id} refresh={refresh} moderator={moderator} />
      ))}
      {posts.hasNextPage && (
        <Button
          className="justify-self-start"
          variant="secondary"
          isLoading={posts.isFetchingNextPage}
          onClick={() => void posts.fetchNextPage()}
        >
          Load more posts
        </Button>
      )}
    </div>
  );
}

function PostForm({
  communities,
  selected,
  post,
  onSave,
  onCancel,
}: {
  communities: Community[];
  selected?: string | undefined;
  post?: Post | undefined;
  onSave: () => void;
  onCancel: () => void;
}) {
  const submit = useMutation({
    mutationFn: (form: FormData) =>
      apiRequest(post ? `/feed/posts/${post.id}` : '/feed/posts', {
        method: post ? 'PATCH' : 'POST',
        body: JSON.stringify({
          title: form.get('title'),
          content: form.get('content'),
          postType: form.get('type') || undefined,
          communityId: form.get('community') || undefined,
          mediaUrl: form.get('media') || undefined,
          codeSnippet: form.get('code'),
          tags: String(form.get('tags') || '')
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean),
        }),
      }),
    onSuccess: onSave,
  });
  return (
    <Card className="p-4">
      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!submit.isPending) submit.mutate(new FormData(event.currentTarget));
        }}
      >
        <label className="grid gap-1">
          Title
          <Input name="title" defaultValue={post?.title ?? ''} maxLength={200} />
        </label>
        {!post && (
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="grid gap-1">
              Post type
              <Select
                name="type"
                options={[
                  { value: 'thought', label: 'Discussion' },
                  { value: 'doubt', label: 'Question' },
                  { value: 'resource', label: 'Resource' },
                  { value: 'milestone', label: 'Learning update' },
                  { value: 'project', label: 'Project' },
                ]}
              />
            </label>
            <label className="grid gap-1">
              Community
              <Combobox
                name="community"
                defaultValue={selected ?? ''}
                searchLabel="Find a community"
                emptyMessage="No communities available"
                noMatchesMessage="No matching communities"
                options={[
                  { value: '', label: 'General feed' },
                  ...communities
                    .filter((item) => item.isMember)
                    .map((item) => ({ value: item.id, label: item.name })),
                ]}
              />
            </label>
          </div>
        )}
        <label className="grid gap-1">
          Post
          <textarea
            className="workspace-textarea min-h-28"
            name="content"
            required
            maxLength={5000}
            defaultValue={post?.content ?? ''}
          />
        </label>
        <details>
          <summary className="cursor-pointer">Add media, a code snippet, or tags</summary>
          <div className="grid gap-2 pt-2">
            <label className="grid gap-1">
              Image or resource URL
              <Input name="media" type="url" defaultValue={post?.media_url ?? ''} />
            </label>
            <label className="grid gap-1">
              Code
              <textarea
                className="workspace-textarea min-h-16 font-mono"
                name="code"
                defaultValue={post?.code_snippet ?? ''}
                maxLength={12000}
              />
            </label>
            <label className="grid gap-1">
              Comma-separated tags
              <Input name="tags" defaultValue={post?.tags.join(', ') ?? ''} />
            </label>
          </div>
        </details>
        {submit.error && (
          <p className="text-danger" role="alert">
            {submit.error.message}
          </p>
        )}
        <div className="flex gap-2">
          <Button type="submit" isLoading={submit.isPending}>
            {post ? 'Save changes' : 'Publish post'}
          </Button>
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  );
}

function PostCard({
  post,
  refresh,
  moderator,
}: {
  post: Post;
  refresh: () => void;
  moderator: boolean;
}) {
  const userId = useAuthStore((state) => state.session?.user.id);
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState(false);
  const [reply, setReply] = useState<string>();
  const [text, setText] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmAction, setConfirmAction] = useState<'delete-post' | 'hide-post' | null>(null);
  const [deletingComment, setDeletingComment] = useState<Comment | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportDetails, setReportDetails] = useState('');
  const comments = useQuery({
    queryKey: ['comments', post.id],
    enabled: open,
    queryFn: ({ signal }) => apiRequest<Comment[]>(`/feed/posts/${post.id}/comments`, { signal }),
  });
  const vote = useMutation({
    mutationFn: (value: number) =>
      apiRequest(`/feed/posts/${post.id}/vote`, { method: 'PUT', body: JSON.stringify({ value }) }),
    onSuccess: refresh,
  });
  const bookmark = useMutation({
    mutationFn: () =>
      apiRequest(`/feed/posts/${post.id}/bookmark`, {
        method: 'PUT',
        body: JSON.stringify({ saved: !post.bookmarked }),
      }),
    onSuccess: refresh,
  });
  const comment = useMutation({
    mutationFn: () =>
      apiRequest(`/feed/posts/${post.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ content: text, parentId: reply }),
      }),
    onSuccess: () => {
      setText('');
      setReply(undefined);
      void comments.refetch();
      refresh();
    },
  });
  const actions = useMutation({
    mutationFn: ({ path, method, body }: { path: string; method: string; body?: string; kind?: 'report' | 'delete-post' | 'hide-post' | 'restore-post' | 'delete-comment' }) =>
      apiRequest(path, { method, ...(body && { body }) }),
    onSuccess: (_, variables) => {
      if (variables.kind === 'report') {
        setReportOpen(false);
        setReportDetails('');
        setNotice('Report submitted.');
        toast.success('Report submitted.');
      } else if (variables.kind === 'delete-post') {
        setConfirmAction(null);
        toast.success('Post deleted.');
      } else if (variables.kind === 'hide-post') {
        setConfirmAction(null);
        toast.success('Post hidden from community feed.');
      } else if (variables.kind === 'restore-post') {
        toast.success('Post restored.');
      } else if (variables.kind === 'delete-comment') {
        setDeletingComment(null);
        void comments.refetch();
        toast.success('Comment deleted.');
      }
      refresh();
    },
    onError: (err: Error) => toast.error(err.message),
  });
  if (edit)
    return (
      <PostForm
        communities={[]}
        post={post}
        onCancel={() => setEdit(false)}
        onSave={() => {
          setEdit(false);
          refresh();
        }}
      />
    );
  return (
    <Card className="min-w-0 space-y-3 p-4 sm:p-5">
      <header className="flex flex-wrap gap-2 text-sm text-text-muted">
        {post.author ? (
          <Link className="font-semibold text-text" to={`/u/${post.author.username}`}>
            {post.author.display_name}
          </Link>
        ) : (
          <span>Gyanix learner</span>
        )}
        {post.community && (
          <Link className="text-primary" to={`/feed?community=${post.community.slug}`}>
            {post.community.name}
          </Link>
        )}
        <time dateTime={post.created_at}>{new Date(post.created_at).toLocaleDateString()}</time>
      </header>
      {post.title && <h2 className="break-words text-lg font-bold">{post.title}</h2>}
      <p className="whitespace-pre-wrap break-words">{post.content}</p>
      {post.media_url &&
        /^https?:\/\//i.test(post.media_url) &&
        (/\.(?:png|jpe?g|webp|gif|avif)(?:[?#]|$)/i.test(post.media_url) ? (
          <a href={post.media_url} target="_blank" rel="noreferrer">
            <img
              className="mt-2 max-h-80 max-w-full rounded-control object-contain"
              src={post.media_url}
              alt="Media attached to this post"
              loading="lazy"
              referrerPolicy="no-referrer"
            />
          </a>
        ) : (
          <a
            className="text-primary underline"
            href={post.media_url}
            target="_blank"
            rel="noreferrer"
          >
            Open shared resource
          </a>
        ))}
      {post.code_snippet && (
        <pre className="overflow-auto rounded-control bg-background p-3">
          <code>{post.code_snippet}</code>
        </pre>
      )}
      <div className="flex flex-wrap items-center gap-1 border-t border-border pt-2">
        <Button
          variant="ghost"
          size="sm"
          aria-label="Upvote"
          aria-pressed={post.vote === 1}
          disabled={vote.isPending}
          onClick={() => vote.mutate(post.vote === 1 ? 0 : 1)}
        >
          <ArrowUp size={16} />
        </Button>
        <span aria-label="Vote score" className="font-mono">
          {post.likes_count}
        </span>
        <Button
          variant="ghost"
          size="sm"
          aria-label="Downvote"
          aria-pressed={post.vote === -1}
          disabled={vote.isPending}
          onClick={() => vote.mutate(post.vote === -1 ? 0 : -1)}
        >
          <ArrowDown size={16} />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={post.bookmarked}
          disabled={bookmark.isPending}
          aria-label={post.bookmarked ? 'Remove bookmark' : 'Bookmark post'}
          onClick={() => bookmark.mutate()}
        >
          <Bookmark size={16} fill={post.bookmarked ? 'currentColor' : 'none'} />
        </Button>
        <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen(!open)}>
          <MessageSquare size={16} />
          {post.comments_count}
        </Button>
        {moderator && (
          <Button
            variant="ghost"
            size="sm"
            disabled={actions.isPending}
            onClick={() => {
              const hidden = !post.community_hidden;
              if (!hidden) {
                actions.mutate({
                  kind: 'restore-post',
                  path: `/feed/posts/${post.id}/moderation`,
                  method: 'PUT',
                  body: JSON.stringify({ hidden }),
                });
              } else {
                actions.reset();
                setConfirmAction('hide-post');
              }
            }}
          >
            {!post.community_hidden ? 'Hide post' : 'Restore post'}
          </Button>
        )}
        {userId === post.author_id ? (
          <>
            <Button variant="ghost" size="sm" onClick={() => setEdit(true)}>
              Edit
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="text-danger hover:bg-danger/10"
              onClick={() => {
                actions.reset();
                setConfirmAction('delete-post');
              }}
            >
              Delete
            </Button>
          </>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              actions.reset();
              setReportDetails('');
              setReportOpen(true);
            }}
          >
            Report
          </Button>
        )}
      </div>
      {(vote.error || bookmark.error || actions.error || comment.error || comments.error) && (
        <p className="text-danger" role="alert">
          {vote.error?.message ||
            bookmark.error?.message ||
            actions.error?.message ||
            comment.error?.message ||
            comments.error?.message}
        </p>
      )}
      {notice && (
        <p className="text-success" role="status">
          {notice}
        </p>
      )}
      {open && (
        <div className="space-y-3 border-t border-border pt-2">
          {comments.isPending && <p role="status">Loading comments…</p>}
          <CommentList
            items={comments.data ?? []}
            userId={userId}
            reply={setReply}
            onDelete={(item) => {
              actions.reset();
              setDeletingComment(item);
            }}
          />
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (text.trim() && !comment.isPending) comment.mutate();
            }}
          >
            {reply && (
              <p>
                Replying to a comment{' '}
                <Button variant="link" onClick={() => setReply(undefined)}>
                  Cancel reply
                </Button>
              </p>
            )}
            <textarea
              className="workspace-textarea min-h-16 w-full"
              aria-label="Comment"
              maxLength={2000}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
            <Button type="submit" size="sm" isLoading={comment.isPending} disabled={!text.trim()}>
              Post {reply ? 'reply' : 'comment'}
            </Button>
          </form>
        </div>
      )}
      {confirmAction && (
        <ConfirmDialog
          title={confirmAction === 'delete-post' ? 'Delete post?' : 'Hide post from feed?'}
          itemName={post.title ?? undefined}
          description={
            confirmAction === 'delete-post'
              ? 'This permanently deletes your post and all its comments.'
              : 'Hidden posts are moved to moderation review until restored.'
          }
          action={confirmAction === 'delete-post' ? 'Delete post' : 'Hide post'}
          pending={actions.isPending}
          error={actions.error?.message}
          onClose={() => {
            if (!actions.isPending) {
              actions.reset();
              setConfirmAction(null);
            }
          }}
          onConfirm={() => {
            if (confirmAction === 'delete-post') {
              actions.mutate({
                kind: 'delete-post',
                path: `/feed/posts/${post.id}`,
                method: 'DELETE',
              });
            } else {
              actions.mutate({
                kind: 'hide-post',
                path: `/feed/posts/${post.id}/moderation`,
                method: 'PUT',
                body: JSON.stringify({ hidden: true }),
              });
            }
          }}
        />
      )}
      {deletingComment && (
        <ConfirmDialog
          title="Delete comment?"
          description="This permanently removes your comment and any nested replies to it."
          action="Delete comment"
          pending={actions.isPending}
          error={actions.error?.message}
          onClose={() => {
            if (!actions.isPending) {
              actions.reset();
              setDeletingComment(null);
            }
          }}
          onConfirm={() =>
            actions.mutate({
              kind: 'delete-comment',
              path: `/feed/comments/${deletingComment.id}`,
              method: 'DELETE',
            })
          }
        />
      )}
      {reportOpen && (
        <Modal
          isOpen
          title="Report post"
          onClose={() => {
            if (!actions.isPending) setReportOpen(false);
          }}
        >
          <Card className="space-y-4 border border-border bg-surface p-5 shadow-popover sm:p-6">
            <h2 className="text-lg font-heading font-semibold">Report post</h2>
            <p className="text-xs text-text-secondary">
              Describe what should be reviewed by moderators.
            </p>
            <textarea
              className="workspace-textarea min-h-24 w-full"
              placeholder="Explain what happened…"
              value={reportDetails}
              maxLength={1000}
              onChange={(event) => setReportDetails(event.target.value)}
            />
            {actions.error && (
              <p role="alert" className="text-xs text-danger">
                {actions.error.message}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={actions.isPending}
                onClick={() => setReportOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                isLoading={actions.isPending}
                disabled={!reportDetails.trim() || actions.isPending}
                onClick={() =>
                  actions.mutate({
                    kind: 'report',
                    path: '/feed/reports',
                    method: 'POST',
                    body: JSON.stringify({
                      targetType: 'post',
                      targetId: post.id,
                      reason: 'other',
                      details: reportDetails.trim().slice(0, 1000),
                    }),
                  })
                }
              >
                Submit report
              </Button>
            </div>
          </Card>
        </Modal>
      )}
    </Card>
  );
}

function CommentList({
  items,
  userId,
  reply,
  onDelete,
  depth = 0,
}: {
  items: Comment[];
  userId?: string | undefined;
  reply: (id: string) => void;
  onDelete: (item: Comment) => void;
  depth?: number;
}) {
  return (
    <ul className="space-y-2">
      {items.map((item) => (
        <li key={item.id} className={depth && depth < 4 ? 'border-l border-border pl-3' : ''}>
          <strong className="text-sm">{item.author?.display_name ?? 'Gyanix learner'}</strong>
          <p className="whitespace-pre-wrap break-words">{item.content}</p>
          <div className="flex items-center gap-3 text-sm">
            <button className="text-primary" type="button" onClick={() => reply(item.id)}>
              Reply
            </button>
            {userId === item.author_id && (
              <button className="text-danger" type="button" onClick={() => onDelete(item)}>
                Delete
              </button>
            )}
          </div>
          {!!item.replies.length && (
            <CommentList
              items={item.replies}
              userId={userId}
              reply={reply}
              onDelete={onDelete}
              depth={depth + 1}
            />
          )}
        </li>
      ))}
    </ul>
  );
}
