import subprocess

def run_user_cmd(cmd: str) -> str:
    return subprocess.check_output(cmd, shell=True).decode()

def bootstrap():
    return eval("2+2")
