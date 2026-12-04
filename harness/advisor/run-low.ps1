# Run a node script at below-normal priority and wait (advisor scratch). Usage: run-low.ps1 <outfile> <node args...>
param([string]$Out, [Parameter(ValueFromRemainingArguments=$true)][string[]]$NodeArgs)
$p = Start-Process node -ArgumentList $NodeArgs -PassThru -NoNewWindow -RedirectStandardOutput $Out
$p.PriorityClass = 'BelowNormal'
$p.WaitForExit()
