import base64
import os
import sys
import paramiko

HOST = os.environ.get("SSHHOST", "106.55.99.104")
USER = os.environ.get("SSHUSER", "ubuntu")
KEY = os.environ.get("SSHKEY", "")

local_path = sys.argv[1]
remote_path = sys.argv[2]

with open(local_path, "rb") as f:
    data = f.read()

b64 = base64.b64encode(data).decode("ascii")

client = paramiko.SSHClient()
client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
client.connect(
    HOST,
    port=22,
    username=USER,
    key_filename=KEY,
    timeout=20,
    banner_timeout=25,
    auth_timeout=25,
    look_for_keys=False,
    allow_agent=False,
)

cmd = "base64 -d > '%s' <<'B64EOF'\n%s\nB64EOF\necho WROTE $(wc -c < '%s')" % (
    remote_path,
    b64,
    remote_path,
)

stdin, stdout, stderr = client.exec_command(cmd, timeout=300)
out = stdout.read().decode("utf-8", "replace").strip()
err = stderr.read().decode("utf-8", "replace").strip()
rc = stdout.channel.recv_exit_status()

print("%s -> %s | local %d bytes | %s" % (os.path.basename(local_path), remote_path, len(data), out))
if err:
    print("ERR:", err)
if rc != 0:
    print("FAILED rc=%d" % rc)
    sys.exit(1)
client.close()
