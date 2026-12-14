/** Project access rules shared by the projects, tasks and notifications routes. */

export function isMember(project, user) {
  return project.ownerId === user.id || (project.memberIds || []).includes(user.id);
}

export function canView(project, user) {
  return user.role === 'admin' || isMember(project, user);
}

export function canEdit(project, user) {
  return user.role === 'admin' || project.ownerId === user.id;
}

export function projectCounts(tasks) {
  const counts = { todo: 0, in_progress: 0, review: 0, done: 0, total: tasks.length };
  for (const task of tasks) {
    if (task.status in counts) counts[task.status] += 1;
  }
  return counts;
}
