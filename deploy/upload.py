import os
import sys
import paramiko

HOST = os.environ.get("SSHHOST", "106.55.99.104")
USER = os.environ.get("SSHUSER", "ubuntu")
KEY = os.environ.get("SSHKEY", "")

local_dir = sys.argv[1]
remote_dir = sys.argv[2]
names = sys.argv[3:]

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

sftp = client.open_sftp()
for name in names:
    lp = os.path.join(local_dir, name)
    rp = remote_dir.rstrip("/") + "/" + name
    sftp.put(lp, rp)
    size = os.path.getsize(lp)
    print("uploaded %-24s %8d bytes" % (name, size))
sftp.close()
client.close()
print("UPLOAD_DONE")
