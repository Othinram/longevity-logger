import React, { useEffect, useMemo, useState } from "react";

/*
  Longevity Logger — single-file React app (v2.2)
  Bugfix & tests (this patch):
  - FIX: Removed stray/duplicated code in toCSV that caused TS2769 and syntax errors
  - FIX: Corrected "\n" string literals in self-tests (previously broken newlines)
  - FIX: Use window.confirm to satisfy eslint no-restricted-globals
  - ADD: More self-tests (empty CSV, meals math)

  Features:
  - Workout templates → structured exercises with per-lift weight in lbs + warm-up guidance
  - Meals: Fasting/Gym/Recovery, itemized foods with quantities → auto calories & macros
  - Daily: supplement checklist with timings
  - LocalStorage persistence, weekly overview, print-optimized
*/

const TABS = ["Dashboard", "Workouts", "Meals", "Daily", "Weekly Overview", "Settings"] as const;

type Tab = typeof TABS[number];

type Energy = "Low" | "Medium" | "High";

type WorkoutType = "Push" | "Pull" | "Legs" | "Yoga" | "Rest";

type Exercise = {
  name: string;
  sets: string; // e.g. "4"
  reps: string; // e.g. "6-8"
  weightLbs?: number; // per-lift editable weight
  notes?: string;
};

type Workout = {
  id: string;
  date: string; // ISO yyyy-mm-dd
  day: string;
  type: WorkoutType;
  warmup?: string;
  exercises: Exercise[];
  energy: Energy;
  notes?: string;
};

type MealType = "Fasting" | "Gym" | "Recovery";

type MealItem = {
  key: string; // food key from DB
  label: string; // readable label
  qty: number; // in default unit of that food
};

type Meal = {
  id: string;
  date: string; // ISO
  meal: "Breakfast" | "Lunch" | "Dinner" | "Snack";
  type: MealType;
  items: MealItem[];
  // computed totals
  calories: number;
  protein: number;
  fat: number;
  carbs: number;
  notes?: string;
};

type Daily = {
  id: string;
  date: string; // ISO yyyy-mm-dd
  meditation: boolean;
  fasting: boolean;
  workout: boolean;
  yoga: boolean;
  sleepHrs?: number;
  mood: "Sad" | "Okay" | "Good" | "Great";
  libido: "Low" | "Neutral" | "High";
  // supplement checklist for the day (by key)
  supplements: Record<string, boolean>;
  notes?: string;
};

function uid() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function isoToday() {
  return new Date().toISOString().slice(0, 10);
}

function getWeekStart(dateISO: string) {
  const d = new Date(dateISO + "T00:00:00");
  const day = (d.getDay() + 6) % 7; // Monday start
  d.setDate(d.getDate() - day);
  return d.toISOString().slice(0, 10);
}

function addDays(dateISO: string, n: number) {
  const d = new Date(dateISO + "T00:00:00");
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

function prettyDay(dateISO: string) {
  return new Date(dateISO + "T00:00:00").toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function download(filename: string, text: string) {
  const el = document.createElement("a");
  el.setAttribute("href", "data:text/plain;charset=utf-8," + encodeURIComponent(text));
  el.setAttribute("download", filename);
  el.style.display = "none";
  document.body.appendChild(el);
  el.click();
  document.body.removeChild(el);
}

function toCSV(rows: Array<Record<string, any>>) {
  if (!rows.length) return "";
  // Build column list without relying on reduce typing quirks
  const colSet = new Set<string>();
  for (const r of rows) {
    for (const k of Object.keys(r)) colSet.add(k);
  }
  const cols = Array.from(colSet);
  const header = cols.join(",");
  const lines = rows.map((r) => cols.map((c) => JSON.stringify(r[c] ?? "")).join(","));
  return [header, ...lines].join("\n");
}

// ---------------- Nutrition Database (approximate) ---------------- //
// Each entry defines a default unit and macro profile per 1 unit
// Units: piece, bowl, cup, g100 (100g cooked/edible)
const FOOD_DB: Record<string, { label: string; unit: "piece" | "bowl" | "cup" | "g100"; kcal: number; p: number; f: number; c: number }> = {
  banana: { label: "Banana (1 piece)", unit: "piece", kcal: 105, p: 1.3, f: 0.4, c: 27 },
  apple: { label: "Apple (1 piece)", unit: "piece", kcal: 95, p: 0.5, f: 0.3, c: 25 },
  watermelon: { label: "Watermelon (1 cup)", unit: "cup", kcal: 46, p: 0.9, f: 0.2, c: 11 },
  papaya: { label: "Papaya (1 cup)", unit: "cup", kcal: 62, p: 0.7, f: 0.4, c: 16 },
  almonds: { label: "Almonds (1 oz)", unit: "piece", kcal: 164, p: 6, f: 14, c: 6 }, // treat qty as ounces
  egg: { label: "Egg (1 piece)", unit: "piece", kcal: 72, p: 6, f: 5, c: 0.6 },
  greekyogurt: { label: "Greek Yogurt (1 cup)", unit: "cup", kcal: 100, p: 17, f: 0, c: 6 },
  oats: { label: "Oatmeal cooked (1 cup)", unit: "cup", kcal: 154, p: 6, f: 3, c: 27 },
  rice: { label: "Rice cooked (1 bowl)", unit: "bowl", kcal: 200, p: 4, f: 0.4, c: 45 },
  quinoa: { label: "Quinoa cooked (1 cup)", unit: "cup", kcal: 222, p: 8, f: 3.6, c: 39 },
  roti: { label: "Roti (1 piece)", unit: "piece", kcal: 120, p: 3, f: 4, c: 18 },
  dal: { label: "Dal cooked (1 bowl)", unit: "bowl", kcal: 198, p: 12, f: 0.8, c: 34 },
  chicken: { label: "Chicken cooked (100g)", unit: "g100", kcal: 165, p: 31, f: 3.6, c: 0 },
  paneer: { label: "Paneer (100g)", unit: "g100", kcal: 265, p: 18, f: 21, c: 4 },
  tofu: { label: "Tofu (100g)", unit: "g100", kcal: 76, p: 8, f: 4.8, c: 1.9 },
  salmon: { label: "Salmon (100g)", unit: "g100", kcal: 208, p: 20, f: 13, c: 0 },
  coconutwater: { label: "Coconut water (1 cup)", unit: "cup", kcal: 45, p: 0, f: 0, c: 11 },
  oliveoil: { label: "Olive oil (1 tbsp)", unit: "piece", kcal: 119, p: 0, f: 14, c: 0 }, // qty in tbsp
};

const FOOD_KEYS = Object.keys(FOOD_DB);

function calcMealTotals(items: MealItem[]) {
  return items.reduce(
    (acc, it) => {
      const f = FOOD_DB[it.key];
      if (!f) return acc;
      acc.calories += f.kcal * it.qty;
      acc.protein += f.p * it.qty;
      acc.fat += f.f * it.qty;
      acc.carbs += f.c * it.qty;
      return acc;
    },
    { calories: 0, protein: 0, fat: 0, carbs: 0 }
  );
}

// ---------------- Supplements (default list) ---------------- //
const SUPPLEMENTS: { key: string; label: string; timing: string }[] = [
  { key: "creatine", label: "Creatine 5g", timing: "Anytime" },
  { key: "d3k2", label: "Vitamin D3 + K2", timing: "Morning" },
  { key: "magnesium", label: "Magnesium", timing: "Night" },
  { key: "zinc", label: "Zinc", timing: "With lunch (alt days)" },
  { key: "omega3", label: "Omega‑3 EPA/DHA", timing: "Morning" },
];

// Storage helpers
const LS_KEYS = {
  workouts: "longevity.workouts",
  meals: "longevity.meals",
  daily: "longevity.daily",
  settings: "longevity.settings",
};

type Settings = {
  currentWeekStart: string; // ISO Monday
};

const defaultSettings: Settings = {
  currentWeekStart: getWeekStart(isoToday()),
};

export default function App() {
  const [tab, setTab] = useState<Tab>("Dashboard");
  const [workouts, setWorkouts] = useState<Workout[]>(() => {
    const raw = localStorage.getItem(LS_KEYS.workouts);
    return raw ? JSON.parse(raw) : [];
  });
  const [meals, setMeals] = useState<Meal[]>(() => {
    const raw = localStorage.getItem(LS_KEYS.meals);
    return raw ? JSON.parse(raw) : [];
  });
  const [daily, setDaily] = useState<Daily[]>(() => {
    const raw = localStorage.getItem(LS_KEYS.daily);
    return raw ? JSON.parse(raw) : [];
  });
  const [settings, setSettings] = useState<Settings>(() => {
    const raw = localStorage.getItem(LS_KEYS.settings);
    return raw ? JSON.parse(raw) : defaultSettings;
  });

  useEffect(() => {
    localStorage.setItem(LS_KEYS.workouts, JSON.stringify(workouts));
  }, [workouts]);
  useEffect(() => {
    localStorage.setItem(LS_KEYS.meals, JSON.stringify(meals));
  }, [meals]);
  useEffect(() => {
    localStorage.setItem(LS_KEYS.daily, JSON.stringify(daily));
  }, [daily]);
  useEffect(() => {
    localStorage.setItem(LS_KEYS.settings, JSON.stringify(settings));
  }, [settings]);

  // ---------- Lightweight self-tests (run once on mount) ----------
  useEffect(() => {
    runSelfTests();
  }, []);

  const weekDays = useMemo(() => {
    const start = settings.currentWeekStart;
    return Array.from({ length: 7 }, (_, i) => addDays(start, i));
  }, [settings.currentWeekStart]);

  function resetToThisWeek() {
    setSettings((s) => ({ ...s, currentWeekStart: getWeekStart(isoToday()) }));
  }

  function changeWeek(deltaWeeks: number) {
    setSettings((s) => ({ ...s, currentWeekStart: addDays(s.currentWeekStart, deltaWeeks * 7) }));
  }

  // Filters for current week
  const workoutsThisWeek = useMemo(
    () => workouts.filter((w) => w.date >= weekDays[0] && w.date <= weekDays[6]),
    [workouts, weekDays]
  );
  const mealsThisWeek = useMemo(
    () => meals.filter((m) => m.date >= weekDays[0] && m.date <= weekDays[6]),
    [meals, weekDays]
  );
  const dailyThisWeek = useMemo(
    () => daily.filter((d) => d.date >= weekDays[0] && d.date <= weekDays[6]),
    [daily, weekDays]
  );

  // Weekly metrics
  const weeklyProtein = mealsThisWeek.reduce((sum, m) => sum + (m.protein || 0), 0);
  const weeklyCalories = mealsThisWeek.reduce((sum, m) => sum + (m.calories || 0), 0);
  const totalWorkouts = workoutsThisWeek.length;
  const sleepAvg = (function () {
    const arr = dailyThisWeek.map((d) => d.sleepHrs || 0).filter((n) => n > 0);
    return arr.length ? (arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1) : "-";
  })();

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-10 bg-white/80 backdrop-blur border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 py-4 flex items-center justify-between">
          <h1 className="text-xl md:text-2xl font-bold">Longevity Logger</h1>
          <div className="flex gap-2">
            <button className="px-3 py-1 rounded-xl bg-slate-900 text-white" onClick={() => window.print()}>Print</button>
            <button className="px-3 py-1 rounded-xl border" onClick={resetToThisWeek}>This Week</button>
          </div>
        </div>
        <nav className="max-w-6xl mx-auto px-2 pb-2">
          <div className="flex flex-wrap gap-2">
            {TABS.map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`px-3 py-2 rounded-2xl border ${tab === t ? "bg-slate-900 text-white" : "bg-white hover:bg-slate-100"}`}
              >
                {t}
              </button>
            ))}
          </div>
        </nav>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 print:px-0">
        <WeekNav settings={settings} onPrev={() => changeWeek(-1)} onNext={() => changeWeek(1)} />

        {tab === "Dashboard" && (
          <Dashboard weekDays={weekDays} workouts={workoutsThisWeek} meals={mealsThisWeek} daily={dailyThisWeek} weeklyProtein={weeklyProtein} weeklyCalories={weeklyCalories} sleepAvg={sleepAvg} />
        )}
        {tab === "Workouts" && (
          <WorkoutsView weekDays={weekDays} workouts={workouts} setWorkouts={setWorkouts} />
        )}
        {tab === "Meals" && (
          <MealsView weekDays={weekDays} meals={meals} setMeals={setMeals} />
        )}
        {tab === "Daily" && (
          <DailyView weekDays={weekDays} daily={daily} setDaily={setDaily} />
        )}
        {tab === "Weekly Overview" && (
          <WeeklyOverview weekDays={weekDays} workouts={workoutsThisWeek} meals={mealsThisWeek} daily={dailyThisWeek} weeklyProtein={weeklyProtein} weeklyCalories={weeklyCalories} sleepAvg={sleepAvg} />
        )}
        {tab === "Settings" && (
          <SettingsView workouts={workouts} meals={meals} daily={daily} setWorkouts={setWorkouts} setMeals={setMeals} setDaily={setDaily} />
        )}
      </main>

      <footer className="max-w-6xl mx-auto px-4 pb-10 text-xs text-slate-500">
        <p>
          Tip: Your data is stored locally in your browser. Export JSON to back it up, or Export CSV to analyze in Excel. You can Import JSON on a new device to restore everything.
        </p>
      </footer>

      <style>{`
        @media print { header, nav, .no-print { display: none !important; } main { padding: 0; } .card { break-inside: avoid; } }
      `}</style>
    </div>
  );
}

function WeekNav({ settings, onPrev, onNext }: { settings: Settings; onPrev: () => void; onNext: () => void }) {
  const end = addDays(settings.currentWeekStart, 6);
  return (
    <div className="flex items-center justify-between mb-4">
      <div className="flex items-center gap-2">
        <button className="px-3 py-1 rounded-xl border" onClick={onPrev}>◀ Prev</button>
        <button className="px-3 py-1 rounded-xl border" onClick={onNext}>Next ▶</button>
      </div>
      <div className="text-sm md:text-base font-medium">
        Week of <span className="font-semibold">{prettyDay(settings.currentWeekStart)}</span> – <span className="font-semibold">{prettyDay(end)}</span>
      </div>
    </div>
  );
}

function SectionCard({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="card bg-white rounded-2xl shadow-sm border mb-6">
      <div className="flex items-center justify-between px-4 py-3 border-b">
        <h2 className="text-lg font-semibold">{title}</h2>
        {right}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

function Dashboard({ weekDays, workouts, meals, daily, weeklyProtein, weeklyCalories, sleepAvg }: { weekDays: string[]; workouts: Workout[]; meals: Meal[]; daily: Daily[]; weeklyProtein: number; weeklyCalories: number; sleepAvg: string }) {
  const totalYoga = workouts.filter((w) => w.type === "Yoga").length + daily.filter((d) => d.yoga).length;
  const fastingDays = daily.filter((d) => d.fasting).length;
  const meditationDays = daily.filter((d) => d.meditation).length;
  const strengthDays = workouts.filter((w) => ["Push", "Pull", "Legs"].includes(w.type)).length;

  return (
    <div>
      <div className="grid md:grid-cols-4 gap-4">
        <Stat label="Workouts" value={String(strengthDays)} sub="Push/Pull/Legs" />
        <Stat label="Yoga/Recovery" value={String(totalYoga)} />
        <Stat label="Protein (g)" value={String(Math.round(weeklyProtein))} />
        <Stat label="Calories" value={String(Math.round(weeklyCalories))} />
        <Stat label="Sleep Avg" value={sleepAvg + " h"} />
        <Stat label="Meditation Days" value={String(meditationDays)} />
        <Stat label="Fasting Days" value={String(fastingDays)} />
        <Stat label="Meals Logged" value={String(meals.length)} />
      </div>

      <SectionCard title="This Week at a Glance">
        <div className="grid md:grid-cols-7 gap-3">
          {weekDays.map((d) => (
            <div key={d} className="border rounded-xl p-3 bg-slate-50">
              <div className="text-xs font-semibold mb-2">{prettyDay(d)}</div>
              <div className="space-y-1 text-xs">
                {workouts.filter((w) => w.date === d).map((w) => (
                  <div key={w.id} className="px-2 py-1 rounded bg-white border">🏋️ {w.type}: {w.exercises.map(e=>e.name).join(", ")}</div>
                ))}
                {meals.filter((m) => m.date === d).map((m) => (
                  <div key={m.id} className="px-2 py-1 rounded bg-white border">🍽️ {m.meal}: {m.items.map(it=>FOOD_DB[it.key]?.label.split(" (")[0]).join(", ")}</div>
                ))}
                {daily.filter((x) => x.date === d).map((x) => (
                  <div key={x.id} className="px-2 py-1 rounded bg-white border">🧠 Mood: {x.mood} • Sleep: {x.sleepHrs ?? "-"}h</div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="bg-white rounded-2xl border shadow-sm p-4">
      <div className="text-xs uppercase tracking-wide text-slate-500">{label}</div>
      <div className="text-2xl font-bold">{value}</div>
      {sub && <div className="text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

/* ---------------- WORKOUTS ---------------- */
const WARMUPS: Record<WorkoutType, string> = {
  Push: "5 min light cardio + shoulder mobility; Ramp sets: Bench 2x10 empty bar, OHP 2x8 light, Scap push-ups 2x10",
  Pull: "5 min rower + hip-hinge drills; Deadlift ramp: 3x5 light, 2x3 moderate; Band face-pulls 2x15",
  Legs: "5 min bike + hip openers; Squat ramp: 3x5 increasing; BW walking lunges 2x10",
  Yoga: "Gentle flow 10 min + breathwork",
  Rest: "Light walk + mobility 10–15 min",
};

function WorkoutsView({ weekDays, workouts, setWorkouts }: { weekDays: string[]; workouts: Workout[]; setWorkouts: React.Dispatch<React.SetStateAction<Workout[]>> }) {
  const [form, setForm] = useState<Workout>({
    id: "",
    date: isoToday(),
    day: "",
    type: "Push",
    warmup: WARMUPS["Push"],
    exercises: [
      { name: "Bench Press", sets: "4", reps: "6-8", weightLbs: undefined },
      { name: "Overhead Press", sets: "3", reps: "8", weightLbs: undefined },
      { name: "Incline DB Press", sets: "3", reps: "10", weightLbs: undefined },
      { name: "Triceps Pushdown", sets: "3", reps: "12", weightLbs: undefined },
      { name: "Plank", sets: "3", reps: "45s", weightLbs: undefined },
    ],
    energy: "Medium",
    notes: "",
  });

  function setTemplate(t: WorkoutType) {
    const templates: Record<WorkoutType, Exercise[]> = {
      Push: [
        { name: "Bench Press", sets: "4", reps: "6-8" },
        { name: "Overhead Press", sets: "3", reps: "8" },
        { name: "Incline DB Press", sets: "3", reps: "10" },
        { name: "Triceps Pushdown", sets: "3", reps: "12" },
        { name: "Plank", sets: "3", reps: "45s" },
      ],
      Pull: [
        { name: "Deadlift (barbell/trap)", sets: "4", reps: "5" },
        { name: "Pull-ups/Lat Pulldown", sets: "3", reps: "8-10" },
        { name: "Row (Barbell/DB)", sets: "3", reps: "8" },
        { name: "Biceps Curl", sets: "3", reps: "12" },
        { name: "Face Pull", sets: "3", reps: "15" },
      ],
      Legs: [
        { name: "Back/Front Squat", sets: "4", reps: "6-8" },
        { name: "Walking Lunge (each)", sets: "3", reps: "12" },
        { name: "Romanian Deadlift", sets: "3", reps: "8" },
        { name: "Calf Raise", sets: "3", reps: "15" },
        { name: "Core (Ab Wheel/Pallof)", sets: "3", reps: "45s" },
      ],
      Yoga: [ { name: "Hip Openers + Breath", sets: "1", reps: "45-60min" } ],
      Rest: [ { name: "Recovery Walk", sets: "1", reps: "20-30min" } ],
    };

    setForm((f) => ({
      ...f,
      type: t,
      warmup: WARMUPS[t],
      exercises: templates[t].map((e) => ({ ...e })),
    }));
  }

  function addExerciseRow() {
    setForm((f) => ({ ...f, exercises: [...f.exercises, { name: "New Exercise", sets: "3", reps: "10" }] }));
  }

  function updateExercise(idx: number, patch: Partial<Exercise>) {
    setForm((f) => {
      const arr = [...f.exercises];
      arr[idx] = { ...arr[idx], ...patch };
      return { ...f, exercises: arr };
    });
  }

  function removeExercise(idx: number) {
    setForm((f) => ({ ...f, exercises: f.exercises.filter((_, i) => i !== idx) }));
  }

  function addWorkout() {
    const day = new Date(form.date + "T00:00:00").toLocaleDateString(undefined, { weekday: "short" });
    const w: Workout = { ...form, id: uid(), day };
    setWorkouts((prev) => [w, ...prev]);
  }

  function remove(id: string) {
    setWorkouts((prev) => prev.filter((x) => x.id !== id));
  }

  const workoutsByDate = useMemo(() => {
    const map: Record<string, Workout[]> = {};
    weekDays.forEach((d) => (map[d] = []));
    workouts.forEach((w) => {
      if (!map[w.date]) map[w.date] = [];
      map[w.date].push(w);
    });
    return map;
  }, [workouts, weekDays]);

  return (
    <div>
      <SectionCard
        title="Add Workout"
        right={
          <div className="flex gap-2 no-print">
            {(["Push", "Pull", "Legs", "Yoga"] as WorkoutType[]).map((t) => (
              <button key={t} className="px-3 py-1 rounded-xl border" onClick={() => setTemplate(t)}>
                {t} Template
              </button>
            ))}
          </div>
        }
      >
        <div className="grid md:grid-cols-8 gap-3 items-start">
          <div className="col-span-2">
            <label className="text-xs">Date</label>
            <input type="date" className="w-full border rounded-xl px-3 py-2" value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} />
          </div>
          <div>
            <label className="text-xs">Type</label>
            <select className="w-full border rounded-xl px-3 py-2" value={form.type} onChange={(e) => setTemplate(e.target.value as WorkoutType)}>
              {(["Push", "Pull", "Legs", "Yoga", "Rest"] as WorkoutType[]).map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </div>
          <div className="md:col-span-5">
            <label className="text-xs">Warm‑up</label>
            <input className="w-full border rounded-xl px-3 py-2" value={form.warmup || ""} onChange={(e) => setForm((f) => ({ ...f, warmup: e.target.value }))} />
          </div>

          <div className="md:col-span-8">
            <div className="text-sm font-medium mb-2">Exercises (weights in <b>lbs</b>)</div>
            <div className="space-y-2">
              {form.exercises.map((ex, idx) => (
                <div key={idx} className="grid md:grid-cols-12 gap-2 items-end border rounded-xl p-3 bg-slate-50">
                  <div className="md:col-span-4">
                    <label className="text-xs">Name</label>
                    <input className="w-full border rounded-xl px-3 py-2" value={ex.name} onChange={(e) => updateExercise(idx, { name: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs">Sets</label>
                    <input className="w-full border rounded-xl px-3 py-2" value={ex.sets} onChange={(e) => updateExercise(idx, { sets: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs">Reps</label>
                    <input className="w-full border rounded-xl px-3 py-2" value={ex.reps} onChange={(e) => updateExercise(idx, { reps: e.target.value })} />
                  </div>
                  <div>
                    <label className="text-xs">Weight (lbs)</label>
                    <input type="number" className="w-full border rounded-xl px-3 py-2" value={(ex.weightLbs ?? "") as any} onChange={(e) => updateExercise(idx, { weightLbs: Number(e.target.value) })} />
                  </div>
                  <div className="md:col-span-3">
                    <label className="text-xs">Notes</label>
                    <input className="w-full border rounded-xl px-3 py-2" value={ex.notes || ""} onChange={(e) => updateExercise(idx, { notes: e.target.value })} />
                  </div>
                  <div className="no-print flex gap-2">
                    <button className="px-3 py-2 rounded-xl border" onClick={() => removeExercise(idx)}>Delete</button>
                  </div>
                </div>
              ))}
              <div className="no-print">
                <button className="px-3 py-2 rounded-xl border" onClick={addExerciseRow}>+ Add Exercise</button>
              </div>
            </div>
          </div>

          <div>
            <label className="text-xs">Energy</label>
            <select className="w-full border rounded-xl px-3 py-2" value={form.energy} onChange={(e) => setForm((f) => ({ ...f, energy: e.target.value as Energy }))}>
              {(["Low", "Medium", "High"] as Energy[]).map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </div>
          <div className="md:col-span-3">
            <label className="text-xs">Session Notes</label>
            <input className="w-full border rounded-xl px-3 py-2" value={form.notes || ""} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
          </div>
          <div className="no-print md:col-span-2">
            <button className="w-full px-4 py-2 rounded-xl bg-slate-900 text-white" onClick={addWorkout}>Add Workout</button>
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title="Week Workouts"
        right={<div className="flex gap-2 no-print"><button className="px-3 py-1 rounded-xl border" onClick={() => download("workouts.csv", toCSV(workouts.map(w=>({ id:w.id, date:w.date, type:w.type, warmup:w.warmup, exercises: JSON.stringify(w.exercises), energy:w.energy, notes:w.notes }))))}>Export CSV</button></div>}
      >
        <div className="grid md:grid-cols-2 gap-3">
          {weekDays.map((d) => (
            <div key={d} className="border rounded-xl p-3">
              <div className="text-sm font-semibold mb-2">{prettyDay(d)}</div>
              <div className="space-y-2">
                {(workoutsByDate[d] || []).map((w) => (
                  <div key={w.id} className="border rounded-xl p-2 bg-slate-50">
                    <div className="text-sm font-medium">{w.type}</div>
                    <div className="text-xs text-slate-600 mb-1">Warm‑up: {w.warmup}</div>
                    <ul className="text-sm list-disc pl-5">
                      {w.exercises.map((e, i) => (
                        <li key={i}>{e.name} — {e.sets}×{e.reps}{typeof e.weightLbs === "number" ? ` @ ${e.weightLbs} lbs` : ""}{e.notes ? ` (${e.notes})` : ""}</li>
                      ))}
                    </ul>
                    <div className="text-xs text-slate-600 mt-1">Energy: {w.energy}{w.notes ? ` • ${w.notes}` : ""}</div>
                    <div className="flex gap-2 mt-2 no-print">
                      <button className="px-2 py-1 rounded-lg border" onClick={() => remove(w.id)}>Delete</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}

/* ---------------- MEALS ---------------- */
function MealsView({ weekDays, meals, setMeals }: { weekDays: string[]; meals: Meal[]; setMeals: React.Dispatch<React.SetStateAction<Meal[]>> }) {
  const [date, setDate] = useState<string>(isoToday());
  const [meal, setMeal] = useState<Meal["meal"]>("Breakfast");
  const [type, setType] = useState<MealType>("Gym");
  const [items, setItems] = useState<MealItem[]>([]);
  const [note, setNote] = useState<string>("");

  // Temporary inputs for adding an item
  const [foodKey, setFoodKey] = useState<string>(FOOD_KEYS[0]);
  const [qty, setQty] = useState<number>(1);

  const totals = useMemo(() => calcMealTotals(items), [items]);

  function addItem() {
    if (!foodKey) return;
    const food = FOOD_DB[foodKey];
    setItems((prev) => [...prev, { key: foodKey, label: food.label, qty: qty || 1 }]);
    setQty(1);
  }

  function removeItem(idx: number) {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  }

  function saveMeal() {
    const m: Meal = {
      id: uid(),
      date,
      meal,
      type,
      items,
      calories: totals.calories,
      protein: totals.protein,
      fat: totals.fat,
      carbs: totals.carbs,
      notes: note || undefined,
    };
    setMeals((prev) => [m, ...prev]);
    // reset
    setItems([]);
    setNote("");
  }

  const mealsByDate = useMemo(() => {
    const map: Record<string, Meal[]> = {};
    weekDays.forEach((d) => (map[d] = []));
    meals.forEach((m) => {
      if (!map[m.date]) map[m.date] = [];
      map[m.date].push(m);
    });
    return map;
  }, [meals, weekDays]);

  return (
    <div>
      <SectionCard
        title="Add Meal (auto-totals from items × quantity)"
        right={<div className="flex gap-2 no-print"><button className="px-3 py-1 rounded-xl border" onClick={() => download("meals.csv", toCSV(meals.map(m=>({ id:m.id, date:m.date, meal:m.meal, type:m.type, calories:Math.round(m.calories), protein:Math.round(m.protein), fat:Math.round(m.fat), carbs:Math.round(m.carbs), items: JSON.stringify(m.items), notes:m.notes }))))}>Export CSV</button></div>}
      >
        <div className="grid md:grid-cols-8 gap-3 items-start">
          <div className="col-span-2">
            <label className="text-xs">Date</label>
            <input type="date" className="w-full border rounded-xl px-3 py-2" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div>
            <label className="text-xs">Meal</label>
            <select className="w-full border rounded-xl px-3 py-2" value={meal} onChange={(e) => setMeal(e.target.value as any)}>
              {["Breakfast", "Lunch", "Dinner", "Snack"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs">Type</label>
            <select className="w-full border rounded-xl px-3 py-2" value={type} onChange={(e) => setType(e.target.value as MealType)}>
              {["Fasting", "Gym", "Recovery"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </div>

          <div className="md:col-span-8">
            <div className="text-sm font-medium mb-2">Add Item</div>
            <div className="grid md:grid-cols-6 gap-2 items-end">
              <div className="md:col-span-3">
                <label className="text-xs">Food</label>
                <select className="w-full border rounded-xl px-3 py-2" value={foodKey} onChange={(e) => setFoodKey(e.target.value)}>
                  {FOOD_KEYS.map((k) => (
                    <option key={k} value={k}>{FOOD_DB[k].label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs">Quantity</label>
                <input type="number" min={0} step={1} className="w-full border rounded-xl px-3 py-2" value={qty as any} onChange={(e) => setQty(Number(e.target.value))} />
              </div>
              <div className="text-xs text-slate-500 md:col-span-2">
                <div className="p-2">Unit: {FOOD_DB[foodKey].unit}</div>
              </div>
              <div className="no-print">
                <button className="px-3 py-2 rounded-xl border" onClick={addItem}>+ Add Item</button>
              </div>
            </div>
          </div>

          <div className="md:col-span-8">
            <div className="text-sm font-medium mb-2">Items</div>
            {items.length ? (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left">
                    <th className="p-2 border-b">Food</th>
                    <th className="p-2 border-b">Qty</th>
                    <th className="p-2 border-b">kcal</th>
                    <th className="p-2 border-b">P</th>
                    <th className="p-2 border-b">F</th>
                    <th className="p-2 border-b">C</th>
                    <th className="p-2 border-b">—</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it, i) => {
                    const f = FOOD_DB[it.key];
                    const kcal = f.kcal * it.qty;
                    const p = f.p * it.qty;
                    const fat = f.f * it.qty;
                    const c = f.c * it.qty;
                    return (
                      <tr key={i}>
                        <td className="p-2 border-b">{f.label}</td>
                        <td className="p-2 border-b">{it.qty}</td>
                        <td className="p-2 border-b">{Math.round(kcal)}</td>
                        <td className="p-2 border-b">{Math.round(p)}</td>
                        <td className="p-2 border-b">{Math.round(fat)}</td>
                        <td className="p-2 border-b">{Math.round(c)}</td>
                        <td className="p-2 border-b no-print"><button className="px-2 py-1 rounded-lg border" onClick={() => removeItem(i)}>Delete</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div className="text-sm text-slate-500">No items yet.</div>
            )}
          </div>

          <div className="md:col-span-6">
            <label className="text-xs">Notes</label>
            <input className="w-full border rounded-xl px-3 py-2" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="md:col-span-2">
            <div className="bg-white border rounded-2xl p-3">
              <div className="text-sm font-semibold mb-1">Totals</div>
              <div className="text-sm">kcal: {Math.round(totals.calories)} • P {Math.round(totals.protein)} • F {Math.round(totals.fat)} • C {Math.round(totals.carbs)}</div>
            </div>
          </div>

          <div className="no-print md:col-span-2">
            <button className="w-full px-4 py-2 rounded-xl bg-slate-900 text-white" onClick={saveMeal}>Save Meal</button>
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Week Meals">
        <div className="grid md:grid-cols-2 gap-3">
          {weekDays.map((d) => (
            <div key={d} className="border rounded-xl p-3">
              <div className="text-sm font-semibold mb-2">{prettyDay(d)}</div>
              <div className="space-y-2">
                {(mealsByDate[d] || []).map((m) => (
                  <div key={m.id} className="border rounded-xl p-2 bg-slate-50">
                    <div className="text-sm font-medium">{m.meal} • {m.type}</div>
                    <div className="text-xs text-slate-600">kcal {Math.round(m.calories)} • P {Math.round(m.protein)} • F {Math.round(m.fat)} • C {Math.round(m.carbs)}</div>
                    <div className="text-xs">{m.items.map(it => FOOD_DB[it.key]?.label.split(" (")[0]).join(", ")}</div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </SectionCard>
    </div>
  );
}

/* ---------------- DAILY ---------------- */
function DailyView({ weekDays, daily, setDaily }: { weekDays: string[]; daily: Daily[]; setDaily: React.Dispatch<React.SetStateAction<Daily[]>> }) {
  const defaultSupps: Record<string, boolean> = Object.fromEntries(SUPPLEMENTS.map(s => [s.key, false]));
  const [form, setForm] = useState<Daily>({
    id: "",
    date: isoToday(),
    meditation: true,
    fasting: false,
    workout: false,
    yoga: false,
    sleepHrs: undefined,
    mood: "Good",
    libido: "Neutral",
    supplements: defaultSupps,
    notes: "",
  });

  function setSupp(key: string, val: boolean) {
    setForm((f) => ({ ...f, supplements: { ...f.supplements, [key]: val } }));
  }

  function saveDaily() {
    const d: Daily = { ...form, id: uid() };
    setDaily((prev) => {
      const others = prev.filter((x) => x.date !== d.date);
      return [d, ...others];
    });
  }

  const dailyByDate = useMemo(() => {
    const map: Record<string, Daily | undefined> = {};
    weekDays.forEach((d) => (map[d] = undefined));
    daily.forEach((x) => (map[x.date] = x));
    return map;
  }, [daily, weekDays]);

  function remove(id: string) {
    setDaily((prev) => prev.filter((x) => x.id !== id));
  }

  return (
    <div>
      <SectionCard
        title="Add / Update Daily"
        right={<div className="flex gap-2 no-print"><button className="px-3 py-1 rounded-xl border" onClick={() => download("daily.csv", toCSV(daily.map(d=>({ id:d.id, date:d.date, meditation:d.meditation, fasting:d.fasting, workout:d.workout, yoga:d.yoga, sleep:d.sleepHrs, mood:d.mood, libido:d.libido, supplements: JSON.stringify(d.supplements), notes:d.notes }))))}>Export CSV</button></div>}
      >
        <div className="grid md:grid-cols-8 gap-3 items-end">
          <div className="col-span-2">
            <label className="text-xs">Date</label>
            <input type="date" className="w-full border rounded-xl px-3 py-2" value={form.date} onChange={(e) => setForm((f) => ({ ...f, date: e.target.value }))} />
          </div>
          <Toggle label="Meditation" value={!!form.meditation} onChange={(v) => setForm((f) => ({ ...f, meditation: v }))} />
          <Toggle label="Fasting" value={!!form.fasting} onChange={(v) => setForm((f) => ({ ...f, fasting: v }))} />
          <Toggle label="Workout" value={!!form.workout} onChange={(v) => setForm((f) => ({ ...f, workout: v }))} />
          <Toggle label="Yoga" value={!!form.yoga} onChange={(v) => setForm((f) => ({ ...f, yoga: v }))} />
          <div>
            <label className="text-xs">Sleep (hrs)</label>
            <input type="number" step="0.1" className="w-full border rounded-xl px-3 py-2" value={(form.sleepHrs ?? "") as any} onChange={(e) => setForm((f) => ({ ...f, sleepHrs: Number(e.target.value) }))} />
          </div>
          <div>
            <label className="text-xs">Mood</label>
            <select className="w-full border rounded-xl px-3 py-2" value={form.mood} onChange={(e) => setForm((f) => ({ ...f, mood: e.target.value as any }))}>
              {["Sad", "Okay", "Good", "Great"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs">Libido</label>
            <select className="w-full border rounded-xl px-3 py-2" value={form.libido} onChange={(e) => setForm((f) => ({ ...f, libido: e.target.value as any }))}>
              {["Low", "Neutral", "High"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </div>

          <div className="md:col-span-8">
            <div className="text-sm font-medium">Supplements</div>
            <div className="grid md:grid-cols-5 gap-2 mt-2">
              {SUPPLEMENTS.map((s) => (
                <label key={s.key} className="flex items-center gap-2 border rounded-xl p-2 bg-slate-50">
                  <input type="checkbox" checked={!!form.supplements[s.key]} onChange={(e) => setSupp(s.key, e.target.checked)} />
                  <div>
                    <div className="text-sm font-medium">{s.label}</div>
                    <div className="text-xs text-slate-600">{s.timing}</div>
                  </div>
                </label>
              ))}
            </div>
          </div>

          <div className="md:col-span-8">
            <label className="text-xs">Notes</label>
            <input className="w-full border rounded-xl px-3 py-2" value={form.notes || ""} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
          </div>

          <div className="no-print">
            <button className="px-4 py-2 rounded-xl bg-slate-900 text-white" onClick={saveDaily}>Save Day</button>
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Week Daily Log">
        <div className="grid md:grid-cols-2 gap-3">
          {weekDays.map((d) => {
            const x = dailyByDate[d];
            return (
              <div key={d} className="border rounded-xl p-3">
                <div className="text-sm font-semibold mb-2">{prettyDay(d)}</div>
                {x ? (
                  <div className="space-y-1 text-sm">
                    <div>✅ Meditation: {x.meditation ? "Yes" : "No"} • Fasting: {x.fasting ? "Yes" : "No"} • Workout: {x.workout ? "Yes" : "No"} • Yoga: {x.yoga ? "Yes" : "No"}</div>
                    <div className="text-xs text-slate-600">Sleep: {x.sleepHrs ?? "-"}h • Mood: {x.mood} • Libido: {x.libido}</div>
                    <div className="text-xs">Supplements: {SUPPLEMENTS.map(s=> x.supplements[s.key] ? s.label : null).filter(Boolean).join(", ") || "—"}</div>
                    {x.notes && <div className="text-xs italic">{x.notes}</div>}
                    <div className="flex gap-2 mt-2 no-print">
                      <button className="px-2 py-1 rounded-lg border" onClick={() => remove(x.id)}>Delete</button>
                    </div>
                  </div>
                ) : (
                  <div className="text-xs text-slate-500">No entry yet.</div>
                )}
              </div>
            );
          })}
        </div>
      </SectionCard>
    </div>
  );
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      <span className="text-sm">{label}</span>
    </label>
  );
}

/* ---------------- WEEKLY OVERVIEW ---------------- */
function WeeklyOverview({ weekDays, workouts, meals, daily, weeklyProtein, weeklyCalories, sleepAvg }: { weekDays: string[]; workouts: Workout[]; meals: Meal[]; daily: Daily[]; weeklyProtein: number; weeklyCalories: number; sleepAvg: string }) {
  const totalWorkouts = workouts.filter((w) => ["Push", "Pull", "Legs"].includes(w.type)).length;
  const fastingDays = daily.filter((d) => d.fasting).length;
  const meditationDays = daily.filter((d) => d.meditation).length;
  const yogaDays = new Set(daily.filter((d) => d.yoga).map((d) => d.date)).size + workouts.filter((w) => w.type === "Yoga").length;

  return (
    <div>
      <SectionCard title="Key Metrics" right={<div className="text-sm text-slate-500">Print this page for your weekly review</div>}>
        <div className="grid md:grid-cols-5 gap-3">
          <Stat label="Strength Sessions" value={String(totalWorkouts)} />
          <Stat label="Yoga/Recovery" value={String(yogaDays)} />
          <Stat label="Meditation Days" value={String(meditationDays)} />
          <Stat label="Fasting Days" value={String(fastingDays)} />
          <Stat label="Protein (g) / Calories" value={`${Math.round(weeklyProtein)} / ${Math.round(weeklyCalories)}`} />
        </div>
      </SectionCard>

      <SectionCard title="Weekly Table (Print-Friendly)">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left">
              <th className="p-2 border-b">Date</th>
              <th className="p-2 border-b">Workout</th>
              <th className="p-2 border-b">Meals (kcal / P/F/C)</th>
              <th className="p-2 border-b">Daily</th>
              <th className="p-2 border-b">Notes</th>
            </tr>
          </thead>
          <tbody>
            {weekDays.map((d) => {
              const ws = workouts.filter((w) => w.date === d);
              const ms = meals.filter((m) => m.date === d);
              const dl = daily.find((x) => x.date === d);
              return (
                <tr key={d} className="align-top">
                  <td className="p-2 border-b whitespace-nowrap">{prettyDay(d)}</td>
                  <td className="p-2 border-b">
                    {ws.length ? ws.map((w) => (
                      <div key={w.id}>
                        <div className="font-medium">{w.type}</div>
                        <div className="text-xs text-slate-600">WU: {w.warmup}</div>
                        <ul className="list-disc pl-5">
                          {w.exercises.map((e, i) => (
                            <li key={i}>{e.name} — {e.sets}×{e.reps}{typeof e.weightLbs === "number" ? ` @ ${e.weightLbs} lbs` : ""}</li>
                          ))}
                        </ul>
                      </div>
                    )) : <span className="text-slate-400">—</span>}
                  </td>
                  <td className="p-2 border-b">
                    {ms.length ? ms.map((m) => (
                      <div key={m.id}>• {m.meal} ({m.type}): {Math.round(m.calories)} kcal • P{Math.round(m.protein)}/F{Math.round(m.fat)}/C{Math.round(m.carbs)}</div>
                    )) : <span className="text-slate-400">—</span>}
                  </td>
                  <td className="p-2 border-b">
                    {dl ? (
                      <div>
                        {dl.meditation ? "🧘 " : ""}{dl.fasting ? "⚡ " : ""}{dl.workout ? "🏋️ " : ""}{dl.yoga ? "🧎 " : ""}
                        <div className="text-slate-500 text-xs">Sleep {dl.sleepHrs ?? "-"}h • Mood {dl.mood} • Libido {dl.libido}</div>
                        <div className="text-slate-500 text-xs">Supps: {SUPPLEMENTS.map(s=> dl.supplements[s.key] ? s.label : null).filter(Boolean).join(", ") || "—"}</div>
                      </div>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="p-2 border-b text-slate-500">{dl?.notes || ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </SectionCard>
    </div>
  );
}

/* ---------------- SETTINGS ---------------- */
function SettingsView({ workouts, meals, daily, setWorkouts, setMeals, setDaily }: { workouts: Workout[]; meals: Meal[]; daily: Daily[]; setWorkouts: React.Dispatch<React.SetStateAction<Workout[]>>; setMeals: React.Dispatch<React.SetStateAction<Meal[]>>; setDaily: React.Dispatch<React.SetStateAction<Daily[]>>; }) {
  function exportJSON() {
    const blob = { version: 2, exportedAt: new Date().toISOString(), workouts, meals, daily };
    download("longevity-logger.json", JSON.stringify(blob, null, 2));
  }

  function importJSON(evt: React.ChangeEvent<HTMLInputElement>) {
    const file = evt.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result));
        if (data.workouts && data.meals && data.daily) {
          setWorkouts(data.workouts);
          setMeals(data.meals);
          setDaily(data.daily);
          alert("Import successful ✔");
        } else {
          alert("Invalid file");
        }
      } catch (e) {
        alert("Could not parse file");
      }
    };
    reader.readAsText(file);
  }

  function clearAll() {
    if (!window.confirm("This will delete ALL your data in this app. Continue?")) return;
    setWorkouts([]);
    setMeals([]);
    setDaily([]);
  }

  return (
    <div>
      <SectionCard title="Data Management">
        <div className="flex flex-col md:flex-row gap-3 items-start md:items-center">
          <button className="px-4 py-2 rounded-xl bg-slate-900 text-white" onClick={exportJSON}>Export JSON</button>
          <label className="px-4 py-2 rounded-xl border cursor-pointer no-print">Import JSON<input className="hidden" type="file" accept="application/json" onChange={importJSON} /></label>
          <button className="px-4 py-2 rounded-xl border" onClick={() => download("workouts.csv", toCSV(workouts.map(w=>({ id:w.id, date:w.date, type:w.type, warmup:w.warmup, exercises: JSON.stringify(w.exercises), energy:w.energy, notes:w.notes }))))}>Export Workouts CSV</button>
          <button className="px-4 py-2 rounded-xl border" onClick={() => download("meals.csv", toCSV(meals.map(m=>({ id:m.id, date:m.date, meal:m.meal, type:m.type, calories:Math.round(m.calories), protein:Math.round(m.protein), fat:Math.round(m.fat), carbs:Math.round(m.carbs), items: JSON.stringify(m.items), notes:m.notes }))))}>Export Meals CSV</button>
          <button className="px-4 py-2 rounded-xl border" onClick={() => download("daily.csv", toCSV(daily.map(d=>({ id:d.id, date:d.date, meditation:d.meditation, fasting:d.fasting, workout:d.workout, yoga:d.yoga, sleep:d.sleepHrs, mood:d.mood, libido:d.libido, supplements: JSON.stringify(d.supplements), notes:d.notes }))))}>Export Daily CSV</button>
          <button className="px-4 py-2 rounded-xl border text-red-600" onClick={clearAll}>Delete All</button>
        </div>
      </SectionCard>
      <SectionCard title="Quick Start">
        <ol className="list-decimal pl-5 space-y-2 text-sm">
          <li>Go to <b>Workouts</b> → pick a template → edit sets/reps/weights (lbs) per exercise → <b>Add Workout</b>.</li>
          <li>Go to <b>Meals</b> → add items with quantities → app auto-calculates calories & macros → <b>Save Meal</b>.</li>
          <li>Go to <b>Daily</b> → tick meditation/fasting/workout/yoga, sleep hours, mood, and check your supplements.</li>
          <li>Open <b>Weekly Overview</b> → review and <b>Print</b> your weekly report.</li>
          <li>Use <b>Settings</b> to Export JSON regularly so you have a backup.</li>
        </ol>
      </SectionCard>
    </div>
  );
}

/* ---------------- DEV SELF-TESTS ---------------- */
function assert(condition: any, msg: string) {
  if (!condition) throw new Error("Test failed: " + msg);
}

function runSelfTests() {
  try {
    // Test 1: toCSV newline & shape
    const rows = [
      { a: 1, b: "x" },
      { a: 2, b: "y" },
    ];
    const csv = toCSV(rows);
    assert(csv.includes("\n"), "CSV should contain newline characters");
    assert(csv.split("\n").length === 3, "CSV should have header + 2 rows");

    // Test 1b: toCSV empty
    const csvEmpty = toCSV([]);
    assert(csvEmpty === "", "Empty CSV should be empty string");

    // Test 2: nutrition math (banana x1 + rice x1 bowl)
    const totals = calcMealTotals([
      { key: "banana", label: "Banana", qty: 1 },
      { key: "rice", label: "Rice", qty: 1 },
    ]);
    assert(Math.round(totals.calories) === 305, "Calories should be approx 305 for banana(105)+rice(200)");
    assert(Math.round(totals.protein) === 5, "Protein should be approx 5g");

    // Test 3: workout warmup exists
    const pushWarmup = WARMUPS["Push"];
    assert(typeof pushWarmup === "string" && pushWarmup.length > 5, "Push warm-up string present");

    // Test 4: toCSV with disjoint keys should include both columns and blank cells
    const csv2 = toCSV([{ a: 1 }, { b: 2 }]);
    const lines2 = csv2.split("\n");
    assert(lines2.length === 3, "CSV2 should have header + 2 rows");
    assert(/a/.test(lines2[0]) && /b/.test(lines2[0]), "CSV2 header should include both a and b");

    // eslint-disable-next-line no-console
    console.log("✔ Longevity Logger self-tests passed");
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(e);
  }
}
