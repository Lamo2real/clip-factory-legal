## 115. The Jobs page shows the average cost per video

Owner request (20 Dec 2026): "a button there where it says the average amount of what I've spent so far per video".

* The Jobs header shows a see-through chip, "Average per video $X.XX", to the left of Select and Make clips.
* It is the mean of `aiCost.totalDollars` over the finished (Ready) jobs in the list that show a cost. Failed, working
  and old jobs with no cost are left out. With no such job the chip is not shown (never a zero).
* It is a read-only chip, not a button that does anything.
