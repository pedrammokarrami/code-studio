export default function register({ routes, db }) {
  routes.push({
    method: 'GET',
    pattern: /^\/api\/summary$/,
    handler: () => {
      const all = db.collection('workouts').all();
      const totals = { workouts: all.length, sets: 0, reps: 0, volume: 0, minutes: 0 };
      const exercises = new Map();
      const focuses = new Map();
      for (const workout of all) {
        totals.sets += workout.sets;
        totals.reps += workout.sets * workout.reps;
        totals.volume += workout.sets * workout.reps * workout.weight;
        totals.minutes += workout.minutes;
        exercises.set(workout.exercise, (exercises.get(workout.exercise) || 0) + 1);
        focuses.set(workout.focus, (focuses.get(workout.focus) || 0) + 1);
      }
      const since = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
      const ranked = (map, key) =>
        [...map.entries()]
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .map(([name, count]) => ({ [key]: name, count }));
      return {
        status: 200,
        body: {
          totals: { ...totals, volume: Math.round(totals.volume) },
          last7: all.filter((workout) => workout.date >= since).length,
          exercises: ranked(exercises, 'exercise'),
          focuses: ranked(focuses, 'focus'),
        },
      };
    },
  });
}
