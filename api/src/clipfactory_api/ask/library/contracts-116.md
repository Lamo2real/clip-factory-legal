## 116. Jobs average cost

A chip under the title.

Owner request (20 Dec 2026): "a button there where it says the average amount of what I've spent so far per video".

* A see-through chip, "Average per video $X.XX", sits under the title row, left of Select (below Make clips).
* It is the mean of `aiCost.totalDollars` over the finished (Ready) jobs in the list that show a cost. Failed, working
  and old jobs with no cost are left out. With no such job the chip is not shown (never a zero).
* If any averaged cost is an estimate it says "about" (§51). It covers only the jobs loaded: **Show older jobs** adds
  more to it.
* On a narrow phone the figure goes under its words, so the chip stays left of Select.
* It is read-only, not a button. Whoever sees a job's cost sees it: members, on their own jobs.
