# Research basis

A targeted evidence review, completed 11 October 2026. It is not a systematic review. The research informs *which* behaviors the brain reacts to; it does not supply the numbers. Every coefficient in [CONDITION_MODEL.md](CONDITION_MODEL.md) is a game-design choice tested by simulation.

## 1. How the evidence maps to the design

| Mechanism | Informed by | What the evidence does not provide |
|---|---|---|
| Tracked time as the main input | Nguyen et al. (2025), short-form video and cognition | Any conversion from minutes to harm |
| Openings as a separate, smaller input | Oulasvirta et al. (2012), checking habits | A cost per opening, or its ratio to time |
| Breaks and phone rest clear fog | Albulescu et al. (2022), micro-breaks; Castelo et al. (2025), reduced access | A recovery rate for short breaks |
| Built-in focus routines, with none claimed best | Biwer et al. (2023); Smits et al. (2025) | A universally best routine |
| Rare, cooled-down reminders only on real distraction | Stothart et al. (2015), notifications disrupt attention | Which motivational wording works best |
| No "dopamine meter" | Nguyen, Naffziger & Berridge (2021); Lindström et al. (2021) | Any measure of dopamine from phone use |
| Two-speed load structure | Banister et al. (1975), impulse-response model of training | Anything about brains; only the mathematical shape is borrowed |
| Late-night multiplier: considered, not used in v1 | Hale & Guan (2015), screen time and sleep | A multiplier value; the review covers children and adolescents |

## 2. Evidence

### Short-form video and attention

Nguyen et al. (2025), *Psychological Bulletin*, synthesized 71 studies with 98,299 participants. Higher short-form-video use was associated with poorer cognition: attention and inhibitory control had reported correlations of −.38 and −.41. These are associations, not percentages of attention lost. There is no causal dose curve, and the review does not show that all uses of these apps have the same effect. [Abstract](https://pubmed.ncbi.nlm.nih.gov/41231585/).

**Design use:** count the duration of selected apps; disclose that app-level tracking cannot see feed content; make no claims of permanent damage or a harmful-minute threshold.

### Reward learning and dopamine

Nguyen, Naffziger, and Berridge (2021) distinguish reward pleasure, motivation, and learning. Dopamine-related systems contribute to cue-triggered *wanting*, which is narrower than a substance that depletes whenever someone enjoys an easy reward. [Review](https://pmc.ncbi.nlm.nih.gov/articles/PMC7978410/).

Lindström et al. (2021) modeled over a million posts from more than 4,000 users and ran a social-reward experiment. The results support reward learning as a contributor to social-media behavior. Posting differs from feed consumption, and dopamine was not measured. [Study](https://www.nature.com/articles/s41467-020-19607-x).

**Design use:** interrupt learned checking with an intentional pause. No "dopamine depleted" meter, no "receptor damage" score, and no timed promise to reset dopamine.

### Repeated checking

Oulasvirta et al. (online 2011, issue 2012) studied brief, repetitive smartphone checking across three studies. Checking could lead into further phone activity and greater use. This supports treating checking as a distinct pattern, but it does not establish the cost of one opening or its ratio to time. [Study](https://doi.org/10.1007/s00779-011-0412-2).

**Design use:** openings add a smaller cost than time. Openings are counted from visits of at least 60 seconds (your choice), and all visits are shown in stats, so brief checks stay visible.

### Reducing constant access

Castelo et al. (2025) ran a randomized trial blocking mobile internet for two weeks and reported improvements in an objective sustained-attention task. The block was broad: calls, texts, and other-device internet remained available. Only 119 of 467 initial participants met the compliance criterion, and attrition limits generalization. [Study](https://pmc.ncbi.nlm.nih.gov/articles/PMC11834938/).

**Design use:** support repeated chances to disconnect and manageable plans. Never claim that a short session repairs a measured amount of attention.

### Breaks and focus schedules

Albulescu et al. (2022) synthesized 22 samples with 2,335 participants. Micro-breaks had small effects on vigor and fatigue; the overall performance effect was not significant. [Meta-analysis](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0272460).

Biwer et al. (2023) studied 87 students. Scheduled 24/6 and 12/3 routines showed some advantages in subjective concentration, motivation, and fatigue over self-regulated breaks; task completion did not differ. [Study](https://bpspsychub.onlinelibrary.wiley.com/doi/10.1111/bjep.12593).

Smits et al. (2025) studied 94 students using Pomodoro, Flowtime, or self-regulated breaks over two hours. Productivity, completion, and flow did not differ; some subjective trajectories favored self-regulation. The small, mostly female sample limits generalization. [Study](https://pmc.ncbi.nlm.nih.gov/articles/PMC12292963/).

**Design use:** offer Pomodoro 25/5, short 12/3 blocks, flexible sessions, and custom routines as choices, described as structured methods rather than the best one.

### Notifications can also interrupt

Stothart et al. (2015) found that phone notifications can disrupt an attention-demanding task even without interaction. This was a laboratory finding and did not test motivational copy. [Abstract](https://pubmed.ncbi.nlm.nih.gov/26121498/).

**Design use:** remind only when a distraction is actually detected, once per episode, with a cooldown and a mute option. Never send periodic messages during clean focus.

### Late-night use

Hale and Guan (2015) systematically reviewed screen time and sleep in school-aged children and adolescents and found consistent adverse associations. The review concerns young people and associations. It does not show that use becomes a specific amount more harmful after a given hour. [Review](https://pmc.ncbi.nlm.nih.gov/articles/PMC4437561/).

**Design use:** no time-of-day multiplier in v1. Late use already costs more the next morning in the model, because less rest remains before waking.

### Training-load models

Banister et al. (1975), "A systems model of training for athletic performance" (*Australian Journal of Sports Medicine*, 7), introduced an impulse-response model with fast and slow components.

**Design use:** the fog/build-up structure borrows only this mathematical shape. It makes no claim about physiology.

## 3. Limits to keep visible

- The app observes device behavior: which app is in the foreground, and whether the screen is on. It never observes attention, content, intent, sleep, or brain health.
- Screen-off audio, such as music or podcasts, counts as phone rest. A screen-on video left playing counts as tracked use.
- Any change in your habits is observed, not caused by the app in any proven way. A small voluntary usability check, if run, reports its actual numbers only.
- Tuning changes are recorded openly in DECISIONS.md. They are never described as neurological calibration.
