@echo off
:: Run as administrator: allows other devices on the private network to reach port 5050.
netsh advfirewall firewall delete rule name="PC Monitor 5050" >nul 2>&1
netsh advfirewall firewall add rule name="PC Monitor 5050" dir=in action=allow protocol=TCP localport=5050 profile=private
pause
