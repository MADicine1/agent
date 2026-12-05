import os
import sys
import paramiko

HOST = os.environ.get("SSHHOST", "106.55.99.104")
USER = os.environ.get("SSHUSER", "ubuntu")
KEY = os.environ.get("SSHKEY", "")
PWD = os.environ.get("SSHPASS", "")

cmd = sys.argv[1] if len(sys.argv) > 1 else "echo hi"

client = paramiko.SSHClient()
client.set_missing_host_key_policy(paramiko.AutoAddPolicy())

kwargs = dict(
    port=22,
    username=USER,
    timeout=20,
    banner_timeout=25,
    auth_timeout=25,
    look_for_keys=False,
    allow_agent=False,
)
if KEY:
    kwargs["key_filename"] = KEY
elif PWD:
    kwargs["password"] = PWD

client.connect(HOST, **kwargs)

stdin, stdout, stderr = client.exec_command(cmd, timeout=600, get_pty=False)
out = stdout.read().decode("utf-8", "replace")
err = stderr.read().decode("utf-8", "replace")
rc = stdout.channel.recv_exit_status()

sys.stdout.write(out)
if err.strip():
    sys.stdout.write("\n--- STDERR ---\n" + err)
sys.stdout.write("\n--- EXIT: %d ---\n" % rc)
client.close()
