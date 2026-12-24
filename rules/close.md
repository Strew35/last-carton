# BalanceGate | Can the line close?

For each feasible label assignment, compare net shipped eaches with the original demand. Under this synthetic exact-fill policy, FILLED requires equality, OPEN means a shortage and OVER requires a separate review. If possible outcomes disagree, HOLD. Even when outcomes agree, preserve the set of possible quantities. Decide which missing label to read by minimizing the worst number of additional scans needed to settle the status. Only FILLED supports closure. No action is posted.
